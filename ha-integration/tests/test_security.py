"""Unit tests for Eevee 3D async SSRF (incl. 6to4/Teredo), O_NOFOLLOW cache reads, concurrent atomic writes, and redaction."""

from __future__ import annotations

import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from conftest import make_sample_snapshot, public_dns_resolver
from custom_components.eevee_3d.const import MAX_SNAPSHOT_BYTES
from custom_components.eevee_3d.security import (
    InvalidSnapshotError,
    UnsafePathError,
    UnsafeUrlError,
    async_validate_sync_url,
    atomic_write_json,
    read_safe_cache_bytes,
    redact_secrets,
    resolve_safe_cache_file,
    safe_project_snapshot_filename,
    validate_snapshot_payload,
    validate_sync_url,
)


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "   ",
        "http://eevee.example.com/api/ha/snapshot",
        "file:///etc/passwd",
        "ftp://eevee.example.com/snapshot.json",
        "javascript:alert(1)",
        "https://user:pass@eevee.example.com/snapshot.json",
        "https://localhost/snapshot.json",
        "https://sub.localhost/snapshot.json",
        "https://metadata.google.internal/computeMetadata/v1/",
        "https://foo.internal/snapshot.json",
        "https://127.0.0.1/snapshot.json",
        "https://[::1]/snapshot.json",
        "https://[::ffff:127.0.0.1]/snapshot.json",
        "https://169.254.169.254/latest/meta-data/",
        "https://[::ffff:169.254.169.254]/latest/meta-data/",
        "https://[fe80::1]/snapshot.json",
        "https://0.0.0.0/snapshot.json",
        "https://10.0.0.5/snapshot.json",
        "https://172.16.0.10/snapshot.json",
        "https://192.168.1.50/snapshot.json",
        "https://100.64.0.1/snapshot.json",
        "https://[fc00::1]/snapshot.json",
        # IPv6 6to4 (embedding 127.0.0.1 & 169.254.169.254) and Teredo tunnels
        "https://[2002:7f00:0001::]/snapshot.json",
        "https://[2002:a9fe:a9fe::]/snapshot.json",
        "https://[2001:0000:4136:e378:8000:63bf:3fff:fdd2]/snapshot.json",
        "https://eevee.example.com/snap\r\nX-Injected: 1",
    ],
)
def test_validate_sync_url_blocks_ssrf_and_ipv6_tunnels(bad_url: str) -> None:
    with pytest.raises(UnsafeUrlError):
        validate_sync_url(bad_url, allow_local_network=False, resolve_dns=True, resolver=public_dns_resolver())


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "resolved_ip",
    [
        "127.0.0.1",
        "169.254.169.254",
        "10.0.0.1",
        "192.168.1.20",
        "172.16.5.2",
        "::1",
        "fe80::1",
        "100.64.0.5",
        "2002:7f00:0001::",
        "2001:0000:4136:e378:8000:63bf:3fff:fdd2",
    ],
)
async def test_async_validate_sync_url_blocks_dns_rebinding_and_tunnels(resolved_ip: str) -> None:
    with pytest.raises(UnsafeUrlError):
        await async_validate_sync_url(
            "https://rebind.example.com/api/ha/snapshot",
            allow_local_network=False,
            resolve_dns=True,
            resolver=public_dns_resolver(resolved_ip),
        )


@pytest.mark.asyncio
async def test_async_validate_sync_url_returns_pinned_public_ips() -> None:
    cleaned, pinned = await async_validate_sync_url(
        "  https://eevee.example.com/api/ha/snapshot  ",
        allow_local_network=False,
        resolve_dns=True,
        resolver=public_dns_resolver("93.184.216.34"),
    )
    assert cleaned == "https://eevee.example.com/api/ha/snapshot"
    assert pinned == ["93.184.216.34"]


def test_validate_sync_url_local_network_mode_permits_lan_but_blocks_loopback_metadata_and_6to4() -> None:
    ok_lan = validate_sync_url(
        "http://192.168.31.10:3000/api/ha/snapshot",
        allow_local_network=True,
        resolve_dns=True,
    )
    assert ok_lan == "http://192.168.31.10:3000/api/ha/snapshot"

    for still_blocked in (
        "http://127.0.0.1:3000/api/ha/snapshot",
        "http://localhost:3000/api/ha/snapshot",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]:3000/api/ha/snapshot",
        "http://[2002:7f00:0001::]/api/ha/snapshot",
        "http://metadata.google.internal/computeMetadata/v1/",
    ):
        with pytest.raises(UnsafeUrlError):
            validate_sync_url(still_blocked, allow_local_network=True, resolve_dns=True)


@pytest.mark.parametrize(
    "bad_name",
    [
        "",
        "../secret.json",
        "..\\secret.json",
        "/etc/passwd",
        "sub/snapshot.json",
        "snap\x00shot.json",
        ".hidden",
        "a" * 70 + ".json",
    ],
)
def test_resolve_safe_cache_file_blocks_path_traversal(tmp_path: Path, bad_name: str) -> None:
    with pytest.raises(UnsafePathError):
        resolve_safe_cache_file(tmp_path, bad_name)


def test_safe_project_snapshot_filename_validation() -> None:
    assert safe_project_snapshot_filename(None) == "snapshot.json"
    assert safe_project_snapshot_filename("") == "snapshot.json"
    assert safe_project_snapshot_filename("proj_villa_180") == "snapshot_proj_villa_180.json"
    for bad in ("../etc", "a/b", "a\\b", ".dot", "proj..1", "a" * 60):
        with pytest.raises(UnsafePathError):
            safe_project_snapshot_filename(bad)


def test_read_safe_cache_bytes_blocks_symlink_and_oversized_files(tmp_path: Path) -> None:
    cache_dir = tmp_path / "cache"
    cache_dir.mkdir()
    outside = tmp_path / "outside.txt"
    outside.write_text("secret", encoding="utf-8")
    link = cache_dir / "snapshot.json"
    os.symlink(outside, link)

    with pytest.raises(UnsafePathError):
        read_safe_cache_bytes(cache_dir, "snapshot.json")

    huge = cache_dir / "huge.json"
    huge.write_bytes(b"x" * 2048)
    with pytest.raises(InvalidSnapshotError):
        read_safe_cache_bytes(cache_dir, "huge.json", max_bytes=1024)

    if hasattr(os, "mkfifo"):
        fifo = cache_dir / "pipe.json"
        os.mkfifo(fifo)
        with pytest.raises(UnsafePathError):
            read_safe_cache_bytes(cache_dir, "pipe.json")


def test_atomic_write_json_concurrent_same_pid_is_race_free(tmp_path: Path) -> None:
    cache_dir = tmp_path / "eevee_3d_cache"

    def _writer(i: int) -> str:
        snap = make_sample_snapshot(project_id=f"proj_{i}", project_name=f"项目 {i}")
        out = atomic_write_json(cache_dir, "snapshot.json", snap)
        return out.name

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(_writer, range(16)))

    assert all(r == "snapshot.json" for r in results)
    assert list(cache_dir.glob(".eevee_tmp_*")) == []
    final_raw = read_safe_cache_bytes(cache_dir, "snapshot.json")
    assert final_raw is not None
    parsed = json.loads(final_raw.decode("utf-8"))
    assert parsed["projectId"].startswith("proj_")


def test_validate_snapshot_payload_deduplicates_by_point_id_preserving_shared_entity() -> None:
    valid = make_sample_snapshot(
        bindings=[
            {"pointId": "p1", "entityId": "light.living_main", "domain": "light", "room": "客厅", "label": "主灯 A"},
            {"pointId": "p2", "entityId": "light.living_main", "domain": "light", "room": "客厅", "label": "主灯 B"},
            {"pointId": "p1", "entityId": "light.living_dup_point", "domain": "light"},
            {"pointId": "bad_ent", "entityId": "not-an-entity-id", "domain": "light"},
            {"pointId": "", "entityId": "switch.empty_point", "domain": "switch"},
        ]
    )
    sanitized = validate_snapshot_payload(valid, raw_size_bytes=512)
    assert [b["pointId"] for b in sanitized["bindings"]] == ["p1", "p2"]
    assert all(b["entityId"] == "light.living_main" for b in sanitized["bindings"])

    with pytest.raises(InvalidSnapshotError):
        validate_snapshot_payload(valid, raw_size_bytes=MAX_SNAPSHOT_BYTES + 1)

    with pytest.raises(InvalidSnapshotError):
        validate_snapshot_payload({"version": 99, "projectId": "p1"})

    with pytest.raises(InvalidSnapshotError):
        validate_snapshot_payload({"version": 1, "projectId": ""})


def test_redact_secrets_strips_sync_code_token_header_bearer_and_query() -> None:
    secret = "EVEE-SYNC-998877-TOPSECRET"
    raw = (
        f"GET https://eevee.example.com/snap?sync_code={secret}&token=tok_abc123 "
        f"Authorization: Bearer {secret} X-Eevee-Sync-Code: {secret} X-Eevee-Sync-Token: tok_hdr_999"
    )
    redacted = redact_secrets(raw, (secret,))
    assert secret not in redacted
    assert "tok_abc123" not in redacted
    assert "tok_hdr_999" not in redacted
    assert "[REDACTED]" in redacted
