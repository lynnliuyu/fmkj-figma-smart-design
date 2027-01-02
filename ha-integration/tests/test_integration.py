"""End-to-end lifecycle tests for Eevee 3D integration: static paths, Lovelace resource, sidebar panel, service, unload."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from conftest import (
    FakeConfigEntry,
    FakeFrontendModule,
    FakeHass,
    FakePanelCustomModule,
    FakeResponse,
    FakeSession,
    make_sample_snapshot,
    public_dns_resolver,
)
from custom_components.eevee_3d import async_setup, async_setup_entry, async_unload_entry
from custom_components.eevee_3d.const import (
    CARD_JS_FILENAME,
    CONF_DEMAND_RENDER,
    CONF_MODE,
    CONF_PANEL_TITLE,
    CONF_SNAPSHOT_JSON,
    CONF_SYNC_CODE,
    CONF_SYNC_URL,
    CONF_THEME,
    DEFAULT_PANEL_TITLE,
    DEFAULT_PANEL_URL_PATH,
    DOMAIN,
    MODE_OFFLINE_IMPORT,
    MODE_ONLINE_SYNC,
    SERVICE_SYNC_NOW,
    SNAPSHOT_FILENAME,
    STATIC_CACHE_URL,
    STATIC_WWW_URL,
)


@pytest.mark.asyncio
async def test_full_entry_setup_sync_service_and_clean_unload(fake_hass: FakeHass) -> None:
    call_count = 0

    def _handler(url: str, headers: dict[str, str]) -> FakeResponse:
        nonlocal call_count
        call_count += 1
        return FakeResponse(
            status=200,
            body=make_sample_snapshot(
                project_id="proj_life_1",
                project_name=f"同步版本 v{call_count}",
            ),
        )

    panel_custom = FakePanelCustomModule()
    frontend = FakeFrontendModule()

    assert await async_setup(fake_hass, {}) is True
    fake_hass.data[DOMAIN].update(
        {
            "_test_session": FakeSession(_handler),
            "_test_resolver": public_dns_resolver("93.184.216.34"),
            "_panel_custom_module": panel_custom,
            "_frontend_module": frontend,
        }
    )

    entry = FakeConfigEntry(
        entry_id="entry_life_1",
        data={
            CONF_MODE: MODE_ONLINE_SYNC,
            CONF_SYNC_URL: "https://eevee.example.com/api/ha/snapshot",
            CONF_SYNC_CODE: "LIFE-TOKEN-123",
            CONF_PANEL_TITLE: DEFAULT_PANEL_TITLE,
            CONF_DEMAND_RENDER: True,
            CONF_THEME: "night",
        },
    )

    assert await async_setup_entry(fake_hass, entry) is True

    # 1. Both static routes mounted: www + local snapshot cache
    mounted_urls = {p["url_path"] for p in fake_hass.http.static_paths}
    assert STATIC_WWW_URL in mounted_urls
    assert STATIC_CACHE_URL in mounted_urls

    # 2. Lovelace card resource auto-registered
    lovelace_items = fake_hass.data["lovelace"].resources.async_items()
    assert len(lovelace_items) == 1
    assert lovelace_items[0]["res_type"] == "module"
    assert f"{STATIC_WWW_URL}/{CARD_JS_FILENAME}" in lovelace_items[0]["url"]

    # 3. Native sidebar panel registered (zero iframe)
    assert len(panel_custom.registered) == 1
    panel_reg = panel_custom.registered[0]
    assert panel_reg["webcomponent_name"] == "eevee-3d-panel"
    assert panel_reg["frontend_url_path"] == DEFAULT_PANEL_URL_PATH
    assert panel_reg["sidebar_title"] == DEFAULT_PANEL_TITLE
    assert panel_reg["embed_iframe"] is False
    assert panel_reg["config"]["snapshot_url"] == f"{STATIC_CACHE_URL}/{SNAPSHOT_FILENAME}"
    assert panel_reg["config"]["demandRender"] is True

    # 4. Snapshot cached on disk & sync_now service refreshes it
    cache_path = Path(fake_hass.config.path("eevee_3d_cache", SNAPSHOT_FILENAME))
    assert cache_path.exists()
    assert json.loads(cache_path.read_text(encoding="utf-8"))["projectName"] == "同步版本 v1"

    assert fake_hass.services.has_service(DOMAIN, SERVICE_SYNC_NOW)
    await fake_hass.services.async_call(DOMAIN, SERVICE_SYNC_NOW, {"entry_id": "entry_life_1"})
    assert call_count == 2
    assert json.loads(cache_path.read_text(encoding="utf-8"))["projectName"] == "同步版本 v2"

    # 5. Clean unload removes sidebar panel & service
    assert await async_unload_entry(fake_hass, entry) is True
    assert DEFAULT_PANEL_URL_PATH in frontend.removed
    assert not fake_hass.services.has_service(DOMAIN, SERVICE_SYNC_NOW)


@pytest.mark.asyncio
async def test_offline_entry_setup_works_with_zero_network(fake_hass: FakeHass) -> None:
    snap = make_sample_snapshot(project_id="proj_airgap_1", project_name="纯内网离线户型")
    panel_custom = FakePanelCustomModule()
    fake_hass.data[DOMAIN] = {"_panel_custom_module": panel_custom}

    entry = FakeConfigEntry(
        entry_id="entry_airgap",
        data={
            CONF_MODE: MODE_OFFLINE_IMPORT,
            CONF_SNAPSHOT_JSON: json.dumps(snap, ensure_ascii=False),
            CONF_PANEL_TITLE: DEFAULT_PANEL_TITLE,
            CONF_DEMAND_RENDER: True,
        },
    )

    assert await async_setup_entry(fake_hass, entry) is True
    assert len(panel_custom.registered) == 1
    cache_path = Path(fake_hass.config.path("eevee_3d_cache", SNAPSHOT_FILENAME))
    assert json.loads(cache_path.read_text(encoding="utf-8"))["projectId"] == "proj_airgap_1"
