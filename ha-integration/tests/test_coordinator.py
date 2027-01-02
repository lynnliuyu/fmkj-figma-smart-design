"""Unit tests for Eevee 3D coordinator: online fetch, redirects, offline fallback, zero secret logging."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

import pytest

from conftest import FakeResponse, FakeSession, FakeHass, make_sample_snapshot, public_dns_resolver
from custom_components.eevee_3d.const import (
    CONF_MODE,
    CONF_SNAPSHOT_JSON,
    CONF_SYNC_CODE,
    CONF_SYNC_URL,
    MAX_SNAPSHOT_BYTES,
    MODE_OFFLINE_IMPORT,
    MODE_ONLINE_SYNC,
    SNAPSHOT_FILENAME,
)
from custom_components.eevee_3d.coordinator import (
    Eevee3DCoordinator,
    EeveeSyncAuthError,
    EeveeSyncConnectionError,
    UpdateFailed,
    async_fetch_eevee_snapshot,
)
from custom_components.eevee_3d.security import InvalidSnapshotError, UnsafeUrlError


@pytest.mark.asyncio
async def test_fetch_snapshot_success_and_headers() -> None:
    snap = make_sample_snapshot()
    session = FakeSession(lambda url, headers: FakeResponse(status=200, body=snap))
    result = await async_fetch_eevee_snapshot(
        session,
        "https://eevee.example.com/api/ha/snapshot",
        "SECRET-CODE-1234",
        resolver=public_dns_resolver("93.184.216.34"),
    )
    assert result["projectId"] == "proj_demo_110"
    assert len(result["bindings"]) == 3
    assert session.calls[0]["allow_redirects"] is False
    assert session.calls[0]["headers"]["X-Eevee-Sync-Code"] == "SECRET-CODE-1234"
    assert session.calls[0]["headers"]["Authorization"] == "Bearer SECRET-CODE-1234"


@pytest.mark.asyncio
async def test_fetch_snapshot_blocks_redirect_to_metadata_ssrf() -> None:
    session = FakeSession(
        lambda url, headers: FakeResponse(
            status=302,
            headers={"Location": "http://169.254.169.254/latest/meta-data/"},
        )
    )
    with pytest.raises(UnsafeUrlError):
        await async_fetch_eevee_snapshot(
            session,
            "https://eevee.example.com/api/ha/snapshot",
            "SECRET-CODE-1234",
            resolver=public_dns_resolver("93.184.216.34"),
        )
    assert len(session.calls) == 1


@pytest.mark.asyncio
async def test_fetch_snapshot_strips_auth_headers_on_cross_origin_redirect() -> None:
    snap = make_sample_snapshot()

    def _handler(url: str, headers: dict[str, str]) -> FakeResponse:
        if "eevee.example.com" in url:
            return FakeResponse(status=302, headers={"Location": "https://cdn.other.example.com/s.json"})
        return FakeResponse(status=200, body=snap)

    session = FakeSession(_handler)
    result = await async_fetch_eevee_snapshot(
        session,
        "https://eevee.example.com/api/ha/snapshot",
        "SECRET-CROSS-ORIGIN-99",
        resolver=public_dns_resolver("93.184.216.34"),
    )
    assert result["projectId"] == "proj_demo_110"
    assert len(session.calls) == 2
    assert "Authorization" in session.calls[0]["headers"]
    assert "Authorization" not in session.calls[1]["headers"]
    assert "X-Eevee-Sync-Code" not in session.calls[1]["headers"]


@pytest.mark.asyncio
async def test_fetch_snapshot_rejects_oversized_content_length_and_auth_401() -> None:
    big_session = FakeSession(
        lambda url, headers: FakeResponse(
            status=200,
            headers={"Content-Length": str(MAX_SNAPSHOT_BYTES + 100)},
            body=b"{}",
        )
    )
    with pytest.raises(InvalidSnapshotError):
        await async_fetch_eevee_snapshot(
            big_session,
            "https://eevee.example.com/api/ha/snapshot",
            resolver=public_dns_resolver(),
        )

    auth_session = FakeSession(lambda url, headers: FakeResponse(status=401, body=b"unauthorized"))
    with pytest.raises(EeveeSyncAuthError):
        await async_fetch_eevee_snapshot(
            auth_session,
            "https://eevee.example.com/api/ha/snapshot",
            "BAD-CODE",
            resolver=public_dns_resolver(),
        )


@pytest.mark.asyncio
async def test_coordinator_writes_cache_and_falls_back_when_offline(
    fake_hass: FakeHass,
    tmp_path: Path,
) -> None:
    snap = make_sample_snapshot()
    online = True

    def _handler(url: str, headers: dict[str, str]) -> FakeResponse:
        if online:
            return FakeResponse(status=200, body=snap)
        raise ConnectionError("network unreachable")

    coord = Eevee3DCoordinator(
        fake_hass,
        entry_id="e1",
        config={
            CONF_MODE: MODE_ONLINE_SYNC,
            CONF_SYNC_URL: "https://eevee.example.com/api/ha/snapshot",
            CONF_SYNC_CODE: "SYNC-TEST-TOKEN-999",
        },
        cache_dir=tmp_path / "cache",
        session=FakeSession(_handler),
        resolver=public_dns_resolver(),
    )

    await coord.async_config_entry_first_refresh()
    assert coord.data is not None
    assert coord.data["projectId"] == "proj_demo_110"
    cache_file = tmp_path / "cache" / SNAPSHOT_FILENAME
    assert cache_file.exists()

    # Now simulate Eevee cloud offline -> must seamlessly fall back to local cache
    online = False
    fallback = await coord.async_sync_now()
    assert fallback["projectId"] == "proj_demo_110"


@pytest.mark.asyncio
async def test_coordinator_never_logs_sync_code_plaintext(
    fake_hass: FakeHass,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret = "ULTRA-SECRET-SYNC-CODE-776655"

    def _failing(url: str, headers: dict[str, str]) -> FakeResponse:
        raise RuntimeError(f"upstream failed with Bearer {secret} and sync_code={secret}")

    coord = Eevee3DCoordinator(
        fake_hass,
        entry_id="e_secret",
        config={
            CONF_MODE: MODE_ONLINE_SYNC,
            CONF_SYNC_URL: f"https://eevee.example.com/api/ha/snapshot?sync_code={secret}",
            CONF_SYNC_CODE: secret,
        },
        cache_dir=tmp_path / "cache_secret",
        session=FakeSession(_failing),
        resolver=public_dns_resolver(),
    )

    assert secret not in repr(coord)

    with caplog.at_level(logging.DEBUG):
        with pytest.raises(UpdateFailed) as exc_info:
            await coord.async_config_entry_first_refresh()

    assert secret not in str(exc_info.value)
    for rec in caplog.records:
        assert secret not in rec.getMessage()


@pytest.mark.asyncio
async def test_coordinator_offline_import_mode_writes_local_cache(fake_hass: FakeHass, tmp_path: Path) -> None:
    snap = make_sample_snapshot(project_id="proj_offline_01", project_name="离线户型")
    coord = Eevee3DCoordinator(
        fake_hass,
        entry_id="e_off",
        config={
            CONF_MODE: MODE_OFFLINE_IMPORT,
            CONF_SNAPSHOT_JSON: json.dumps(snap, ensure_ascii=False),
        },
        cache_dir=tmp_path / "offline_cache",
    )
    await coord.async_config_entry_first_refresh()
    assert coord.data is not None
    assert coord.data["projectId"] == "proj_offline_01"
    assert (tmp_path / "offline_cache" / SNAPSHOT_FILENAME).exists()
