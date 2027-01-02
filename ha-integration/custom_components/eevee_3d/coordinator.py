"""Data coordinator and snapshot cache manager for Eevee 3D."""

from __future__ import annotations

import json
import logging
from datetime import timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit

from .const import (
    CACHE_DIR_NAME,
    CONF_ALLOW_LOCAL_NETWORK,
    CONF_MODE,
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
    SYNC_REQUEST_TIMEOUT_SEC,
)
from .security import (
    InvalidSnapshotError,
    ResolverFn,
    UnsafeUrlError,
    atomic_write_json,
    redact_secrets,
    resolve_safe_cache_file,
    validate_snapshot_payload,
    validate_sync_url,
)

_LOGGER = logging.getLogger(__name__)

try:
    from homeassistant.helpers.aiohttp_client import async_get_clientsession
    from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
except ImportError:  # pragma: no cover - allows pure Python test execution without HA installed
    async_get_clientsession = None

    class UpdateFailed(Exception):
        """Fallback UpdateFailed when homeassistant is not installed."""

    class DataUpdateCoordinator:  # type: ignore[no-redef]
        """Minimal compatible fallback coordinator for local unit testing."""

        def __init__(self, hass: Any, logger: logging.Logger, *, name: str, update_interval: timedelta | None = None) -> None:
            self.hass = hass
            self.logger = logger
            self.name = name
            self.update_interval = update_interval
            self.data: dict[str, Any] | None = None

        async def async_config_entry_first_refresh(self) -> None:
            self.data = await self._async_update_data()

        async def async_request_refresh(self) -> None:
            self.data = await self._async_update_data()


class EeveeSyncAuthError(Exception):
    """Raised when Eevee rejects the provided sync code (401/403)."""


class EeveeSyncConnectionError(Exception):
    """Raised when the Eevee endpoint cannot be reached or returns an HTTP error."""


async def async_fetch_eevee_snapshot(
    session: Any,
    sync_url: str,
    sync_code: str = "",
    *,
    allow_local_network: bool = False,
    resolve_dns: bool = True,
    resolver: ResolverFn | None = None,
) -> dict[str, Any]:
    """Fetch and validate an Eevee sync snapshot with SSRF validation on every redirect hop."""
    current_url = validate_sync_url(
        sync_url,
        allow_local_network=allow_local_network,
        resolve_dns=resolve_dns,
        resolver=resolver,
    )
    headers: dict[str, str] = {"Accept": "application/json"}
    token = (sync_code or "").strip()
    if token:
        headers["X-Eevee-Sync-Code"] = token
        headers["Authorization"] = f"Bearer {token}"

    initial_parts = urlsplit(current_url)
    initial_origin = (
        initial_parts.scheme.lower(),
        (initial_parts.hostname or "").lower(),
        initial_parts.port or (443 if initial_parts.scheme.lower() == "https" else 80),
    )

    for hop in range(MAX_REDIRECT_HOPS + 1):
        try:
            async with session.get(
                current_url,
                headers=headers,
                allow_redirects=False,
                timeout=SYNC_REQUEST_TIMEOUT_SEC,
            ) as response:
                status = int(response.status)
                if status in (301, 302, 303, 307, 308):
                    if hop >= MAX_REDIRECT_HOPS:
                        raise EeveeSyncConnectionError("Too many redirects from Eevee sync endpoint")
                    location = response.headers.get("Location") or response.headers.get("location")
                    if not location:
                        raise EeveeSyncConnectionError("Redirect response missing Location header")
                    next_url = urljoin(current_url, str(location))
                    current_url = validate_sync_url(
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

                content_length = response.headers.get("Content-Length") or response.headers.get("content-length")
                if content_length is not None:
                    try:
                        if int(content_length) > MAX_SNAPSHOT_BYTES:
                            raise InvalidSnapshotError("Snapshot Content-Length exceeds 10 MiB limit")
                    except ValueError:
                        pass

                raw_bytes = await response.read()
                if len(raw_bytes) > MAX_SNAPSHOT_BYTES:
                    raise InvalidSnapshotError("Downloaded snapshot exceeds 10 MiB limit")

                try:
                    decoded = json.loads(raw_bytes.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError) as err:
                    raise InvalidSnapshotError("Snapshot body is not valid UTF-8 JSON") from err

                return validate_snapshot_payload(decoded, raw_size_bytes=len(raw_bytes))
        except (UnsafeUrlError, EeveeSyncAuthError, InvalidSnapshotError, EeveeSyncConnectionError):
            raise
        except Exception as err:
            safe_msg = redact_secrets(str(err), (token,))
            _LOGGER.warning("Eevee 3D sync request failed: %s", safe_msg)
            raise EeveeSyncConnectionError(f"Unable to connect to Eevee sync endpoint: {safe_msg}") from None

    raise EeveeSyncConnectionError("Exceeded redirect limit")


class Eevee3DCoordinator(DataUpdateCoordinator):
    """Coordinates periodic & on-demand sync of Eevee 3D snapshots into HA local static cache."""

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
        self._session = session
        self._resolve_dns = resolve_dns
        self._resolver = resolver
        self.cache_dir: Path = cache_dir or Path(hass.config.path(CACHE_DIR_NAME))
        self.last_snapshot_path: Path | None = None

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

    def _get_session(self) -> Any:
        if self._session is not None:
            return self._session
        if async_get_clientsession is None:
            raise EeveeSyncConnectionError("HTTP client session unavailable")
        return async_get_clientsession(self.hass)

    def _read_disk_cache(self) -> dict[str, Any] | None:
        try:
            target = resolve_safe_cache_file(self.cache_dir, SNAPSHOT_FILENAME)
            if not target.exists():
                return None
            raw = target.read_bytes()
            if len(raw) > MAX_SNAPSHOT_BYTES:
                return None
            return validate_snapshot_payload(json.loads(raw.decode("utf-8")), raw_size_bytes=len(raw))
        except Exception:
            return None

    async def _async_write_cache(self, snapshot: dict[str, Any]) -> Path:
        if hasattr(self.hass, "async_add_executor_job"):
            path = await self.hass.async_add_executor_job(
                atomic_write_json, self.cache_dir, SNAPSHOT_FILENAME, snapshot
            )
        else:
            path = atomic_write_json(self.cache_dir, SNAPSHOT_FILENAME, snapshot)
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
                self._get_session(),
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

    async def async_sync_now(self) -> dict[str, Any]:
        """Immediately refresh snapshot from Eevee (or re-validate offline import) and write cache."""
        snapshot = await self._async_update_data()
        self.data = snapshot
        return snapshot
