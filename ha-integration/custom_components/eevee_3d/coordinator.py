"""Data coordinator and snapshot cache manager for Eevee 3D."""

from __future__ import annotations

import json
import logging
import socket
import time
from datetime import timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit

from .const import (
    CACHE_DIR_NAME,
    CONF_ALLOW_LOCAL_NETWORK,
    CONF_MODE,
    CONF_PROJECT_ID,
    CONF_SNAPSHOT_JSON,
    CONF_SYNC_CODE,
    CONF_SYNC_URL,
    DEFAULT_SCAN_INTERVAL_MINUTES,
    DOMAIN,
    MAX_REDIRECT_HOPS,
    MAX_SNAPSHOT_BYTES,
    MODE_OFFLINE_IMPORT,
    MODE_ONLINE_SYNC,
    SNAPSHOT_FILENAME,
    SYNC_MIN_INTERVAL_SEC,
    SYNC_REQUEST_TIMEOUT_SEC,
)
from .security import (
    InvalidSnapshotError,
    ResolverFn,
    UnsafePathError,
    UnsafeUrlError,
    async_validate_sync_url,
    atomic_write_json,
    read_safe_cache_bytes,
    redact_secrets,
    safe_project_snapshot_filename,
    validate_snapshot_payload,
)

_LOGGER = logging.getLogger(__name__)
_STREAM_CHUNK_BYTES = 65536

try:
    import aiohttp
    from aiohttp.abc import AbstractResolver
except ImportError:  # pragma: no cover - optional when running pure-Python tests without aiohttp
    aiohttp = None

    class AbstractResolver:  # type: ignore[no-redef]
        """Minimal base stub when aiohttp is not installed."""


try:
    from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
except ImportError:  # pragma: no cover - allows pure Python test execution without HA installed

    class UpdateFailed(Exception):
        """Fallback UpdateFailed when homeassistant is not installed."""

    class DataUpdateCoordinator:  # type: ignore[no-redef]
        """Minimal compatible fallback coordinator for local unit testing."""

        def __init__(
            self,
            hass: Any,
            logger: logging.Logger,
            *,
            name: str,
            update_interval: timedelta | None = None,
        ) -> None:
            self.hass = hass
            self.logger = logger
            self.name = name
            self.update_interval = update_interval
            self.data: dict[str, Any] | None = None

        def async_set_updated_data(self, data: dict[str, Any]) -> None:
            self.data = data

        async def async_config_entry_first_refresh(self) -> None:
            self.async_set_updated_data(await self._async_update_data())

        async def async_request_refresh(self) -> None:
            self.async_set_updated_data(await self._async_update_data())


class EeveeSyncAuthError(Exception):
    """Raised when Eevee rejects the provided sync code (401/403)."""


class EeveeSyncConnectionError(Exception):
    """Raised when the Eevee endpoint cannot be reached or returns an HTTP error."""


class PinnedIpResolver(AbstractResolver):
    """Per-request DNS resolver pinning validated IPs and port to prevent DNS rebinding TOCTOU while keeping TLS SNI."""

    def __init__(
        self,
        expected_host: str,
        pinned_ips: list[str],
        *,
        expected_port: int | None = None,
    ) -> None:
        self._expected_host = expected_host.strip().lower().rstrip(".")
        self._pinned_ips = list(pinned_ips)
        self._expected_port = expected_port

    async def resolve(
        self,
        host: str,
        port: int = 0,
        family: int = socket.AF_UNSPEC,
    ) -> list[dict[str, Any]]:
        normalized = host.strip().lower().rstrip(".")
        if normalized != self._expected_host:
            raise UnsafeUrlError(f"Unexpected host lookup during pinned request: {normalized}")
        if self._expected_port is not None and port not in (0, self._expected_port):
            raise UnsafeUrlError(f"Unexpected port lookup during pinned request: {port}")

        records: list[dict[str, Any]] = []
        for ip in self._pinned_ips:
            ip_family = socket.AF_INET6 if ":" in ip else socket.AF_INET
            if family not in (socket.AF_UNSPEC, ip_family):
                continue
            records.append(
                {
                    "hostname": host,
                    "host": ip,
                    "port": port,
                    "family": ip_family,
                    "proto": socket.IPPROTO_TCP,
                    "flags": socket.AI_NUMERICHOST,
                }
            )
        if not records:
            raise UnsafeUrlError(f"No pinned IP matches requested family for '{normalized}'")
        return records

    async def close(self) -> None:
        return None


async def _async_read_bounded_body(response: Any, *, max_bytes: int = MAX_SNAPSHOT_BYTES) -> bytes:
    """Stream response body in 64 KiB chunks and abort immediately if size exceeds `max_bytes`."""
    content_length = response.headers.get("Content-Length") or response.headers.get("content-length")
    if content_length is not None:
        try:
            if int(content_length) > max_bytes:
                raise InvalidSnapshotError("Snapshot Content-Length exceeds 10 MiB limit")
        except ValueError:
            pass

    content = getattr(response, "content", None)
    if content is not None and hasattr(content, "iter_chunked"):
        buf = bytearray()
        async for chunk in content.iter_chunked(_STREAM_CHUNK_BYTES):
            if not chunk:
                continue
            if len(buf) + len(chunk) > max_bytes:
                if hasattr(response, "close"):
                    response.close()
                raise InvalidSnapshotError("Downloaded snapshot exceeds 10 MiB limit")
            buf.extend(chunk)
        return bytes(buf)

    raw_bytes = await response.read()
    if len(raw_bytes) > max_bytes:
        raise InvalidSnapshotError("Downloaded snapshot exceeds 10 MiB limit")
    return raw_bytes


async def _async_perform_hop(
    *,
    session: Any | None,
    url: str,
    host: str,
    port: int,
    pinned_ips: list[str],
    headers: dict[str, str],
) -> tuple[int, dict[str, str], bytes | None]:
    """Execute one HTTP GET hop using either injected test session or a per-request IP-pinned aiohttp connector."""
    if session is not None:
        async with session.get(
            url,
            headers=headers,
            allow_redirects=False,
            timeout=SYNC_REQUEST_TIMEOUT_SEC,
        ) as response:
            status = int(response.status)
            resp_headers = dict(response.headers)
            if status in (301, 302, 303, 307, 308) or status >= 400:
                return status, resp_headers, None
            body = await _async_read_bounded_body(response, max_bytes=MAX_SNAPSHOT_BYTES)
            return status, resp_headers, body

    if aiohttp is None:
        raise EeveeSyncConnectionError("HTTP client library (aiohttp) unavailable")

    connector = aiohttp.TCPConnector(
        resolver=PinnedIpResolver(host, pinned_ips, expected_port=port) if pinned_ips else None,
        limit=2,
        force_close=True,
    )
    timeout = aiohttp.ClientTimeout(total=SYNC_REQUEST_TIMEOUT_SEC)
    client_session = aiohttp.ClientSession(connector=connector, timeout=timeout)
    try:
        async with client_session.get(
            url,
            headers=headers,
            allow_redirects=False,
        ) as response:
            status = int(response.status)
            resp_headers = dict(response.headers)
            if status in (301, 302, 303, 307, 308) or status >= 400:
                return status, resp_headers, None
            body = await _async_read_bounded_body(response, max_bytes=MAX_SNAPSHOT_BYTES)
            return status, resp_headers, body
    finally:
        await client_session.close()


async def async_fetch_eevee_snapshot(
    session: Any | None,
    sync_url: str,
    sync_code: str = "",
    *,
    allow_local_network: bool = False,
    resolve_dns: bool = True,
    resolver: ResolverFn | None = None,
) -> dict[str, Any]:
    """Fetch and validate an Eevee sync snapshot with async SSRF + IP pinning on every redirect hop."""
    current_url, pinned_ips = await async_validate_sync_url(
        sync_url,
        allow_local_network=allow_local_network,
        resolve_dns=resolve_dns,
        resolver=resolver,
    )
    headers: dict[str, str] = {"Accept": "application/json"}
    token = (sync_code or "").strip()
    if token:
        headers["X-Eevee-Sync-Code"] = token
        headers["X-Eevee-Sync-Token"] = token
        headers["Authorization"] = f"Bearer {token}"

    initial_parts = urlsplit(current_url)
    initial_origin = (
        initial_parts.scheme.lower(),
        (initial_parts.hostname or "").lower(),
        initial_parts.port or (443 if initial_parts.scheme.lower() == "https" else 80),
    )

    for hop in range(MAX_REDIRECT_HOPS + 1):
        cur_parts = urlsplit(current_url)
        cur_host = (cur_parts.hostname or "").lower()
        cur_port = cur_parts.port or (443 if cur_parts.scheme.lower() == "https" else 80)
        try:
            status, resp_headers, raw_bytes = await _async_perform_hop(
                session=session,
                url=current_url,
                host=cur_host,
                port=cur_port,
                pinned_ips=pinned_ips,
                headers=headers,
            )

            if status in (301, 302, 303, 307, 308):
                if hop >= MAX_REDIRECT_HOPS:
                    raise EeveeSyncConnectionError("Too many redirects from Eevee sync endpoint")
                location = resp_headers.get("Location") or resp_headers.get("location")
                if not location:
                    raise EeveeSyncConnectionError("Redirect response missing Location header")
                next_url = urljoin(current_url, str(location))
                current_url, pinned_ips = await async_validate_sync_url(
                    next_url,
                    allow_local_network=allow_local_network,
                    resolve_dns=resolve_dns,
                    resolver=resolver,
                )
                next_parts = urlsplit(current_url)
                next_origin = (
                    next_parts.scheme.lower(),
                    (next_parts.hostname or "").lower(),
                    next_parts.port or (443 if next_parts.scheme.lower() == "https" else 80),
                )
                if next_origin != initial_origin:
                    headers = {"Accept": "application/json"}
                continue

            if status in (401, 403):
                raise EeveeSyncAuthError("Invalid or expired Eevee sync code")
            if status >= 400:
                raise EeveeSyncConnectionError(f"Eevee sync endpoint returned HTTP {status}")

            body = raw_bytes or b""
            try:
                decoded = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as err:
                raise InvalidSnapshotError("Snapshot body is not valid UTF-8 JSON") from err

            return validate_snapshot_payload(decoded, raw_size_bytes=len(body))
        except (UnsafeUrlError, EeveeSyncAuthError, InvalidSnapshotError, EeveeSyncConnectionError):
            raise
        except Exception as err:
            safe_msg = redact_secrets(str(err), (token,))
            _LOGGER.warning("Eevee 3D sync request failed: %s", safe_msg)
            raise EeveeSyncConnectionError(f"Unable to connect to Eevee sync endpoint: {safe_msg}") from None

    raise EeveeSyncConnectionError("Exceeded redirect limit")


class Eevee3DCoordinator(DataUpdateCoordinator):
    """Coordinates periodic & on-demand sync of Eevee 3D snapshots into HA local disk cache."""

    def __init__(
        self,
        hass: Any,
        *,
        entry_id: str,
        config: dict[str, Any],
        cache_dir: Path | None = None,
        session: Any | None = None,
        resolve_dns: bool = True,
        resolver: ResolverFn | None = None,
        scan_interval_minutes: int = DEFAULT_SCAN_INTERVAL_MINUTES,
    ) -> None:
        self.entry_id = entry_id
        self._mode: str = str(config.get(CONF_MODE) or MODE_ONLINE_SYNC)
        self._sync_url: str = str(config.get(CONF_SYNC_URL) or "").strip()
        self._sync_code: str = str(config.get(CONF_SYNC_CODE) or "").strip()
        self._offline_json: str = str(config.get(CONF_SNAPSHOT_JSON) or "").strip()
        self._allow_local_network: bool = bool(config.get(CONF_ALLOW_LOCAL_NETWORK, False))
        self.project_id: str = str(config.get(CONF_PROJECT_ID) or "").strip()
        self._session = session
        self._resolve_dns = resolve_dns
        self._resolver = resolver
        self.cache_dir: Path = cache_dir or Path(hass.config.path(CACHE_DIR_NAME))
        self.last_snapshot_path: Path | None = None
        self._last_manual_sync_mono: float = 0.0

        interval = (
            timedelta(minutes=max(5, int(scan_interval_minutes)))
            if self._mode == MODE_ONLINE_SYNC
            else None
        )
        super().__init__(
            hass,
            _LOGGER,
            name=f"{DOMAIN}_{entry_id}",
            update_interval=interval,
        )

    def __repr__(self) -> str:
        safe_url = redact_secrets(self._sync_url, (self._sync_code,))
        return f"<Eevee3DCoordinator entry_id={self.entry_id!r} mode={self._mode!r} url={safe_url!r}>"

    def _read_disk_cache(self) -> dict[str, Any] | None:
        candidates: list[str] = []
        if self.project_id:
            try:
                candidates.append(safe_project_snapshot_filename(self.project_id))
            except UnsafePathError:
                pass
        candidates.append(SNAPSHOT_FILENAME)

        for filename in candidates:
            try:
                raw = read_safe_cache_bytes(self.cache_dir, filename, max_bytes=MAX_SNAPSHOT_BYTES)
                if raw is None:
                    continue
                return validate_snapshot_payload(json.loads(raw.decode("utf-8")), raw_size_bytes=len(raw))
            except Exception:
                continue
        return None

    def _write_cache_files_sync(self, snapshot: dict[str, Any]) -> Path:
        pid = str(snapshot.get("projectId") or self.project_id or "").strip()
        primary_path: Path | None = None
        if pid:
            try:
                per_project_name = safe_project_snapshot_filename(pid)
                primary_path = atomic_write_json(self.cache_dir, per_project_name, snapshot)
            except UnsafePathError:
                primary_path = None
        default_path = atomic_write_json(self.cache_dir, SNAPSHOT_FILENAME, snapshot)
        return primary_path or default_path

    async def _async_write_cache(self, snapshot: dict[str, Any]) -> Path:
        pid = str(snapshot.get("projectId") or "").strip()
        if pid:
            self.project_id = pid
        if hasattr(self.hass, "async_add_executor_job"):
            path = await self.hass.async_add_executor_job(self._write_cache_files_sync, snapshot)
        else:
            path = self._write_cache_files_sync(snapshot)
        self.last_snapshot_path = path
        return path

    async def _async_update_data(self) -> dict[str, Any]:
        if self._mode == MODE_OFFLINE_IMPORT:
            if self._offline_json:
                raw_bytes = self._offline_json.encode("utf-8")
                try:
                    decoded = json.loads(self._offline_json)
                    snapshot = validate_snapshot_payload(decoded, raw_size_bytes=len(raw_bytes))
                except (json.JSONDecodeError, InvalidSnapshotError) as err:
                    raise UpdateFailed(f"Offline snapshot JSON invalid: {err}") from err
                await self._async_write_cache(snapshot)
                return snapshot
            cached = self._read_disk_cache()
            if cached is not None:
                return cached
            raise UpdateFailed("No offline snapshot JSON or local cache available")

        try:
            snapshot = await async_fetch_eevee_snapshot(
                self._session,
                self._sync_url,
                self._sync_code,
                allow_local_network=self._allow_local_network,
                resolve_dns=self._resolve_dns,
                resolver=self._resolver,
            )
            await self._async_write_cache(snapshot)
            _LOGGER.info(
                "Eevee 3D snapshot synced: project=%s bindings=%d",
                snapshot.get("projectId"),
                len(snapshot.get("bindings", [])),
            )
            return snapshot
        except (UnsafeUrlError, EeveeSyncAuthError, InvalidSnapshotError, EeveeSyncConnectionError) as err:
            safe_msg = redact_secrets(str(err), (self._sync_code,))
            _LOGGER.warning("Eevee 3D sync failed (%s); attempting local cache fallback", safe_msg)
            cached = self._read_disk_cache()
            if cached is not None and not isinstance(err, (UnsafeUrlError, EeveeSyncAuthError)):
                return cached
            raise UpdateFailed(safe_msg) from None

    async def async_sync_now(self, *, enforce_rate_limit: bool = False) -> dict[str, Any]:
        """Immediately refresh snapshot from Eevee (or offline JSON), write cache, and notify coordinator listeners."""
        now = time.monotonic()
        if enforce_rate_limit and self._last_manual_sync_mono > 0.0:
            if now - self._last_manual_sync_mono < SYNC_MIN_INTERVAL_SEC:
                if self.data is not None:
                    return self.data
        self._last_manual_sync_mono = now
        snapshot = await self._async_update_data()
        self.async_set_updated_data(snapshot)
        return snapshot
