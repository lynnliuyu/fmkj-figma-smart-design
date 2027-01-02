"""Security helpers for Eevee 3D integration: async SSRF + IP pinning, O_NOFOLLOW cache I/O, and redaction."""

from __future__ import annotations

import asyncio
import errno
import inspect
import ipaddress
import json
import os
import re
import socket
import stat
import tempfile
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit

from .const import MAX_SNAPSHOT_BYTES, SNAPSHOT_FILENAME, SNAPSHOT_SCHEMA_VERSION

_SAFE_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
_SAFE_PROJECT_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$")
_ENTITY_ID_RE = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$", re.IGNORECASE)
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")
_SENSITIVE_QUERY_RE = re.compile(
    r"([?&](?:token|sync_code|code|key|secret|auth|password)=)([^&#\s]+)",
    re.IGNORECASE,
)
_BEARER_RE = re.compile(r"(Bearer\s+)([^\s,;\"']+)", re.IGNORECASE)
_HEADER_SECRET_RE = re.compile(
    r"(X-Eevee-Sync-(?:Code|Token)\s*[:=]\s*)([^\s,;\"']+)",
    re.IGNORECASE,
)

# Hostnames unconditionally blocked even if allow_local_network=True
_ALWAYS_BLOCKED_HOSTS = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "metadata.google.internal",
        "metadata.goog",
        "metadata",
        "169.254.169.254",
    }
)

_IPV4_CGNAT = ipaddress.ip_network("100.64.0.0/10")
_IPV4_LINK_LOCAL = ipaddress.ip_network("169.254.0.0/16")
_IPV4_LOOPBACK = ipaddress.ip_network("127.0.0.0/8")
_IPV4_UNSPECIFIED = ipaddress.ip_network("0.0.0.0/8")
_IPV6_LINK_LOCAL = ipaddress.ip_network("fe80::/10")


class UnsafeUrlError(ValueError):
    """Raised when a user-supplied or redirected URL violates SSRF safety rules."""


class UnsafePathError(ValueError):
    """Raised when a cache filename, project_id, or path attempts traversal or symlink escape."""


class InvalidSnapshotError(ValueError):
    """Raised when an Eevee sync snapshot fails structural or size validation."""


ResolverFn = Callable[[str, int], Any]


def _default_sync_resolver(host: str, port: int) -> list[tuple[Any, ...]]:
    return socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)


def _normalize_ip(raw_ip: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    addr = ipaddress.ip_address(raw_ip.split("%", 1)[0])
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        return addr.ipv4_mapped
    return addr


def _check_ip_allowed(
    addr: ipaddress.IPv4Address | ipaddress.IPv6Address,
    *,
    allow_local_network: bool,
) -> None:
    # Block IPv6 6to4 (2002::/16) and Teredo (2001::/32) tunneling outright — they can embed 127.0.0.1 / 169.254.169.254
    # while Python's ipaddress reports is_global == True.
    if isinstance(addr, ipaddress.IPv6Address):
        if addr.sixtofour is not None or addr.teredo is not None:
            raise UnsafeUrlError("URL resolves to a forbidden IPv6 6to4/Teredo tunnel address")

    if (
        addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_unspecified
        or addr.is_reserved
    ):
        raise UnsafeUrlError("URL resolves to a forbidden loopback, link-local, or metadata IP")

    if isinstance(addr, ipaddress.IPv4Address):
        if addr in _IPV4_LINK_LOCAL or addr in _IPV4_LOOPBACK or addr in _IPV4_UNSPECIFIED:
            raise UnsafeUrlError("URL resolves to a forbidden IPv4 address range")
        if addr in _IPV4_CGNAT and not allow_local_network:
            raise UnsafeUrlError("URL resolves to carrier-grade NAT address")
    elif addr in _IPV6_LINK_LOCAL:
        raise UnsafeUrlError("URL resolves to a forbidden IPv6 link-local address")

    if addr.is_private and not allow_local_network:
        raise UnsafeUrlError(
            "URL resolves to a private network IP (enable local network sync explicitly if self-hosted)"
        )

    if not allow_local_network and not addr.is_global:
        raise UnsafeUrlError("URL resolves to a non-global IP address")


def _parse_and_precheck_url(url: str, *, allow_local_network: bool) -> tuple[str, str, int, ipaddress.IPv4Address | ipaddress.IPv6Address | None]:
    if not isinstance(url, str):
        raise UnsafeUrlError("URL must be a string")

    cleaned = url.strip()
    if not cleaned or _CONTROL_CHAR_RE.search(cleaned):
        raise UnsafeUrlError("URL is empty or contains invalid control characters")

    parsed = urlsplit(cleaned)
    scheme = parsed.scheme.lower()
    if allow_local_network:
        if scheme not in ("https", "http"):
            raise UnsafeUrlError(f"Unsupported URL scheme: {scheme or 'missing'}")
    elif scheme != "https":
        raise UnsafeUrlError("Sync URL must use HTTPS unless local network mode is enabled")

    if parsed.username is not None or parsed.password is not None:
        raise UnsafeUrlError("URL must not contain embedded username or password credentials")

    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        raise UnsafeUrlError("URL is missing a hostname")

    if host in _ALWAYS_BLOCKED_HOSTS or host.endswith(".localhost") or host.endswith(".internal"):
        raise UnsafeUrlError(f"Hostname '{host}' is blocked for SSRF protection")

    try:
        port = parsed.port or (443 if scheme == "https" else 80)
    except ValueError as err:
        raise UnsafeUrlError("URL port is invalid") from err

    literal_ip: ipaddress.IPv4Address | ipaddress.IPv6Address | None = None
    try:
        literal_ip = _normalize_ip(host)
    except ValueError:
        literal_ip = None

    if literal_ip is not None:
        _check_ip_allowed(literal_ip, allow_local_network=allow_local_network)

    return cleaned, host, port, literal_ip


def _validate_resolved_records(
    host: str,
    infos: list[tuple[Any, ...]],
    *,
    allow_local_network: bool,
) -> list[str]:
    if not infos:
        raise UnsafeUrlError(f"Hostname '{host}' returned no DNS records")

    pinned: list[str] = []
    seen: set[str] = set()
    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        raw_ip = str(sockaddr[0]).split("%", 1)[0]
        resolved_ip = _normalize_ip(raw_ip)
        _check_ip_allowed(resolved_ip, allow_local_network=allow_local_network)
        ip_str = str(resolved_ip)
        if ip_str not in seen:
            seen.add(ip_str)
            pinned.append(ip_str)

    if not pinned:
        raise UnsafeUrlError(f"Hostname '{host}' resolved to no usable IP addresses")
    return pinned


async def async_validate_sync_url(
    url: str,
    *,
    allow_local_network: bool = False,
    resolve_dns: bool = True,
    resolver: ResolverFn | None = None,
) -> tuple[str, list[str]]:
    """Asynchronously validate a sync URL against SSRF and return `(cleaned_url, pinned_ips)`."""
    cleaned, host, port, literal_ip = _parse_and_precheck_url(
        url, allow_local_network=allow_local_network
    )
    if literal_ip is not None:
        return cleaned, [str(literal_ip)]

    if not resolve_dns:
        return cleaned, []

    loop = asyncio.get_running_loop()
    try:
        if resolver is None:
            infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        elif inspect.iscoroutinefunction(resolver):
            infos = await resolver(host, port)
        else:
            infos = await loop.run_in_executor(None, resolver, host, port)
    except OSError as err:
        raise UnsafeUrlError(f"Failed to resolve hostname '{host}'") from err

    pinned = _validate_resolved_records(host, list(infos), allow_local_network=allow_local_network)
    return cleaned, pinned


def validate_sync_url(
    url: str,
    *,
    allow_local_network: bool = False,
    resolve_dns: bool = True,
    resolver: ResolverFn | None = None,
) -> str:
    """Synchronous URL validator (use `async_validate_sync_url` inside async HA runtime)."""
    cleaned, host, port, literal_ip = _parse_and_precheck_url(
        url, allow_local_network=allow_local_network
    )
    if literal_ip is not None or not resolve_dns:
        return cleaned

    lookup = resolver or _default_sync_resolver
    try:
        infos = lookup(host, port)
    except OSError as err:
        raise UnsafeUrlError(f"Failed to resolve hostname '{host}'") from err

    _validate_resolved_records(host, list(infos), allow_local_network=allow_local_network)
    return cleaned


def safe_project_snapshot_filename(project_id: str | None) -> str:
    """Return per-project snapshot filename (`snapshot_<id>.json`) or default `snapshot.json`."""
    if project_id is None:
        return SNAPSHOT_FILENAME
    cleaned = str(project_id).strip()
    if not cleaned:
        return SNAPSHOT_FILENAME
    if (
        "\x00" in cleaned
        or "/" in cleaned
        or "\\" in cleaned
        or ".." in cleaned
        or not _SAFE_PROJECT_ID_RE.match(cleaned)
    ):
        raise UnsafePathError("Invalid project_id for snapshot cache lookup")
    return f"snapshot_{cleaned}.json"


def resolve_safe_cache_file(base_dir: Path | str, filename: str) -> Path:
    """Resolve a filename inside base_dir while blocking directory traversal and symlink escapes."""
    if not isinstance(filename, str) or not filename:
        raise UnsafePathError("Cache filename must be a non-empty string")
    if "\x00" in filename or "/" in filename or "\\" in filename or ".." in filename:
        raise UnsafePathError("Cache filename contains forbidden path traversal characters")
    if not _SAFE_FILENAME_RE.match(filename):
        raise UnsafePathError("Cache filename contains unsupported characters")

    base_path = Path(base_dir)
    base_real = base_path.resolve(strict=False)
    candidate_raw = base_real / filename
    if candidate_raw.is_symlink():
        raise UnsafePathError("Cache target must not be a symbolic link")

    candidate_real = candidate_raw.resolve(strict=False)
    try:
        candidate_real.relative_to(base_real)
    except ValueError as err:
        raise UnsafePathError("Resolved cache path escapes the cache directory") from err

    if str(candidate_real) == str(base_real):
        raise UnsafePathError("Cache target cannot be the cache directory itself")

    return candidate_real


def read_safe_cache_bytes(
    base_dir: Path | str,
    filename: str,
    *,
    max_bytes: int = MAX_SNAPSHOT_BYTES,
) -> bytes | None:
    """Read a cache file safely using O_NOFOLLOW and a strict bounded read (anti-symlink TOCTOU & anti-OOM)."""
    target = resolve_safe_cache_file(base_dir, filename)
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    try:
        fd = os.open(target, flags)
    except FileNotFoundError:
        return None
    except OSError as err:
        if err.errno == errno.ELOOP:
            raise UnsafePathError("Cache target is a symbolic link") from err
        raise

    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise UnsafePathError("Cache target must be a regular file")
        if st.st_size > max_bytes:
            raise InvalidSnapshotError(f"Cached snapshot exceeds maximum allowed size ({max_bytes} bytes)")

        buf = bytearray()
        limit = max_bytes + 1
        while len(buf) < limit:
            chunk = os.read(fd, min(65536, limit - len(buf)))
            if not chunk:
                break
            buf.extend(chunk)
        if len(buf) > max_bytes:
            raise InvalidSnapshotError(f"Cached snapshot exceeds maximum allowed size ({max_bytes} bytes)")
        return bytes(buf)
    finally:
        os.close(fd)


def redact_secrets(text: str, secrets: Iterable[str | None] = ()) -> str:
    """Redact sync codes, bearer tokens, and sensitive query parameters from logs and errors."""
    out = str(text)
    for secret in secrets:
        if not secret:
            continue
        token = str(secret).strip()
        if len(token) < 3:
            continue
        out = out.replace(token, "[REDACTED]")
        encoded = quote(token, safe="")
        if encoded and encoded != token:
            out = out.replace(encoded, "[REDACTED]")

    out = _SENSITIVE_QUERY_RE.sub(r"\1[REDACTED]", out)
    out = _BEARER_RE.sub(r"\1[REDACTED]", out)
    out = _HEADER_SECRET_RE.sub(r"\1[REDACTED]", out)
    return out


def validate_snapshot_payload(raw: Any, *, raw_size_bytes: int | None = None) -> dict[str, Any]:
    """Validate and sanitize an Eevee sync snapshot JSON object aligned with Lane 1 (#902 / #905)."""
    if raw_size_bytes is not None and raw_size_bytes > MAX_SNAPSHOT_BYTES:
        raise InvalidSnapshotError(
            f"Snapshot exceeds maximum allowed size ({MAX_SNAPSHOT_BYTES} bytes)"
        )
    if not isinstance(raw, dict):
        raise InvalidSnapshotError("Snapshot payload must be a JSON object")

    version = raw.get("version", SNAPSHOT_SCHEMA_VERSION)
    if version != SNAPSHOT_SCHEMA_VERSION:
        raise InvalidSnapshotError(f"Unsupported snapshot version: {version}")

    project_id = raw.get("projectId")
    if not isinstance(project_id, str) or not project_id.strip():
        raise InvalidSnapshotError("Snapshot is missing a valid projectId")

    project_name = raw.get("projectName")
    if not isinstance(project_name, str) or not project_name.strip():
        project_name = "Eevee 3D 全屋"

    updated_at = raw.get("updatedAt")
    if not isinstance(updated_at, str) or not updated_at.strip():
        updated_at = ""

    floorplan = raw.get("floorplan")
    if floorplan is not None and not isinstance(floorplan, dict):
        raise InvalidSnapshotError("Snapshot floorplan must be a JSON object or null")

    raw_bindings = raw.get("bindings", [])
    if not isinstance(raw_bindings, list):
        raise InvalidSnapshotError("Snapshot bindings must be a list")

    # Deduplicate by pointId (aligned with #905): multiple 3D points may legitimately share one HA relay entityId.
    sanitized_bindings: list[dict[str, str]] = []
    seen_points: set[str] = set()
    for item in raw_bindings:
        if not isinstance(item, dict):
            continue
        point_id = str(item.get("pointId") or "").strip()
        entity_id = str(item.get("entityId") or "").strip()
        if not point_id or not _ENTITY_ID_RE.match(entity_id):
            continue
        if point_id in seen_points:
            continue
        seen_points.add(point_id)
        domain = str(item.get("domain") or entity_id.split(".", 1)[0]).strip().lower()
        entry: dict[str, str] = {
            "pointId": point_id,
            "entityId": entity_id,
            "domain": domain,
        }
        room = str(item.get("room") or "").strip()
        label = str(item.get("label") or "").strip()
        if room:
            entry["room"] = room
        if label:
            entry["label"] = label
        sanitized_bindings.append(entry)

    raw_card_config = raw.get("cardConfig")
    card_config: dict[str, Any] = {}
    if isinstance(raw_card_config, dict):
        for key in (
            "type",
            "title",
            "project_id",
            "demandRender",
            "theme",
            "wallMode",
            "show_header",
            "show_device_bar",
        ):
            if key in raw_card_config:
                card_config[key] = raw_card_config[key]

    return {
        "version": SNAPSHOT_SCHEMA_VERSION,
        "projectId": project_id.strip(),
        "projectName": project_name.strip(),
        "updatedAt": updated_at.strip(),
        "floorplan": floorplan,
        "bindings": sanitized_bindings,
        "cardConfig": card_config,
    }


def atomic_write_json(base_dir: Path | str, filename: str, payload: dict[str, Any]) -> Path:
    """Atomically write validated JSON using a unique temp file + fsync + os.replace (concurrency-safe)."""
    base_path = Path(base_dir)
    base_path.mkdir(parents=True, exist_ok=True)
    base_real = base_path.resolve(strict=False)
    target = resolve_safe_cache_file(base_real, filename)

    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_SNAPSHOT_BYTES:
        raise InvalidSnapshotError("Serialized snapshot exceeds maximum allowed size")

    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=base_real,
            prefix=".eevee_tmp_",
            suffix=".json",
            delete=False,
        ) as fh:
            tmp_path = Path(fh.name)
            fh.write(encoded)
            fh.flush()
            os.fsync(fh.fileno())
        if target.is_symlink():
            raise UnsafePathError("Cache target must not be a symbolic link")
        os.replace(tmp_path, target)
        tmp_path = None
    finally:
        if tmp_path is not None and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
    return target
