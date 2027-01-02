"""Unit tests for Eevee 3D SSRF, path traversal, symlink escape, size limit, and secret redaction."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from conftest import make_sample_snapshot, public_dns_resolver
from custom_components.eevee_3d.const import MAX_SNAPSHOT_BYTES
from custom_components.eevee_3d.security import (
    InvalidSnapshotError,
    UnsafePathError,
    UnsafeUrlError,
    atomic_write_json,
    redact_secrets,
    resolve_safe_cache_file,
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
        "https://eevee.example.com/snap\r\nX-Injected: 1",
    ],
)
def test_validate_sync_url_blocks_ssrf_and_unsafe_inputs(bad_url: str) -> None:
    with pytest.raises(UnsafeUrlError):
        validate_sync_url(bad_url, allow_local_network=False, resolve_dns=True, resolver=public_dns_resolver())


@pytest.mark.parametrize(
    "resolved_ip",
    ["127.0.0.1", "169.254.169.254", "10.0.0.1", "192.168.1.20", "172.16.5.2", "::1", "fe80::1", "100.64.0.5"],
)
def test_validate_sync_url_blocks_dns_rebinding_to_forbidden_ips(resolved_ip: str) -> None:
    with pytest.raises(UnsafeUrlError):
        validate_sync_url(
            "https://rebind.example.com/api/ha/snapshot",
            allow_local_network=False,
            resolve_dns=True,
            resolver=public_dns_resolver(resolved_ip),
        )


def test_validate_sync_url_allows_public_https() -> None:
    out = validate_sync_url(
        "  https://eevee.example.com/api/ha/snapshot  ",
        allow_local_network=False,
        resolve_dns=True,
        resolver=public_dns_resolver("93.184.216.34"),
    )
    assert out == "https://eevee.example.com/api/ha/snapshot"


def test_validate_sync_url_local_network_mode_permits_lan_but_blocks_loopback_and_metadata() -> None:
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


def test_resolve_safe_cache_file_blocks_symlink_escape(tmp_path: Path) -> None:
    cache_dir = tmp_path / "cache"
    cache_dir.mkdir()
    outside = tmp_path / "outside.txt"
    outside.write_text("secret", encoding="utf-8")
    link = cache_dir / "snapshot.json"
    os.symlink(outside, link)

    with pytest.raises(UnsafePathError):
        resolve_safe_cache_file(cache_dir, "snapshot.json")


def test_atomic_write_json_writes_clean_file_and_leaves_no_tmp(tmp_path: Path) -> None:
    snap = make_sample_snapshot()
    out = atomic_write_json(tmp_path / "eevee_3d_cache", "snapshot.json", snap)
    assert out.exists()
    assert out.name == "snapshot.json"
    assert list(out.parent.glob("tmp_*")) == []


def test_validate_snapshot_payload_enforces_size_schema_and_sanitizes_bindings() -> None:
    valid = make_sample_snapshot(
        bindings=[
            {"pointId": "p1", "entityId": "light.living_main", "domain": "light", "room": "客厅", "label": "主灯"},
            {"pointId": "p1_dup", "entityId": "light.living_main", "domain": "light"},
            {"pointId": "bad_ent", "entityId": "not-an-entity-id", "domain": "light"},
            {"pointId": "", "entityId": "switch.empty_point", "domain": "switch"},
        ]
    )
    sanitized = validate_snapshot_payload(valid, raw_size_bytes=512)
    assert len(sanitized["bindings"]) == 1
    assert sanitized["bindings"][0]["entityId"] == "light.living_main"

    with pytest.raises(InvalidSnapshotError):
        validate_snapshot_payload(valid, raw_size_bytes=MAX_SNAPSHOT_BYTES + 1)

    with pytest.raises(InvalidSnapshotError):
        validate_snapshot_payload({"version": 99, "projectId": "p1"})

    with pytest.raises(InvalidSnapshotError):
        validate_snapshot_payload({"version": 1, "projectId": ""})


def test_redact_secrets_strips_sync_code_bearer_header_and_query_tokens() -> None:
    secret = "EVEE-SYNC-998877-TOPSECRET"
    raw = (
        f"GET https://eevee.example.com/snap?sync_code={secret}&token=tok_abc123 "
        f"Authorization: Bearer {secret} X-Eevee-Sync-Code: {secret}"
    )
    redacted = redact_secrets(raw, (secret,))
    assert secret not in redacted
    assert "tok_abc123" not in redacted
    assert "[REDACTED]" in redacted
