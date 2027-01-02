"""Unit tests for Eevee 3D pure-GUI Config Flow and Options Flow (zero YAML)."""

from __future__ import annotations

import json
import logging

import pytest

from conftest import FakeConfigEntry, FakeHass, FakeResponse, FakeSession, make_sample_snapshot, public_dns_resolver
from custom_components.eevee_3d.config_flow import AbortFlow, Eevee3DConfigFlow
from custom_components.eevee_3d.const import (
    CONF_DEMAND_RENDER,
    CONF_MODE,
    CONF_PANEL_TITLE,
    CONF_PROJECT_ID,
    CONF_SCAN_INTERVAL,
    CONF_SNAPSHOT_JSON,
    CONF_SYNC_CODE,
    CONF_SYNC_URL,
    CONF_THEME,
    DOMAIN,
    MODE_OFFLINE_IMPORT,
    MODE_ONLINE_SYNC,
)


@pytest.mark.asyncio
async def test_config_flow_shows_mode_menu(fake_hass: FakeHass) -> None:
    flow = Eevee3DConfigFlow()
    flow.hass = fake_hass
    res = await flow.async_step_user()
    assert res["type"] == "menu"
    assert res["menu_options"] == [MODE_ONLINE_SYNC, MODE_OFFLINE_IMPORT]


@pytest.mark.asyncio
async def test_config_flow_online_sync_success_and_duplicate_abort(fake_hass: FakeHass) -> None:
    snap = make_sample_snapshot(project_id="proj_gui_1", project_name="滨江三居室")
    fake_hass.data[DOMAIN] = {
        "_test_session": FakeSession(lambda url, headers: FakeResponse(status=200, body=snap)),
        "_test_resolver": public_dns_resolver("93.184.216.34"),
    }

    flow = Eevee3DConfigFlow()
    flow.hass = fake_hass
    res = await flow.async_step_online_sync(
        {
            CONF_SYNC_URL: "https://eevee.example.com/api/ha/snapshot",
            CONF_SYNC_CODE: "GUI-SYNC-CODE-01",
            CONF_PANEL_TITLE: "🏡 我的 3D 家",
            CONF_DEMAND_RENDER: True,
            CONF_THEME: "night",
        }
    )
    assert res["type"] == "create_entry"
    assert res["title"] == "滨江三居室"
    assert res["data"][CONF_MODE] == MODE_ONLINE_SYNC
    assert res["data"][CONF_PROJECT_ID] == "proj_gui_1"
    assert res["data"][CONF_DEMAND_RENDER] is True

    # Duplicate project unique_id must abort cleanly
    flow2 = Eevee3DConfigFlow()
    flow2.hass = fake_hass
    flow2._existing_unique_ids = {f"{DOMAIN}_proj_gui_1"}
    with pytest.raises(AbortFlow) as exc:
        await flow2.async_step_online_sync(
            {
                CONF_SYNC_URL: "https://eevee.example.com/api/ha/snapshot",
                CONF_SYNC_CODE: "GUI-SYNC-CODE-01",
            }
        )
    assert exc.value.reason == "already_configured"


@pytest.mark.asyncio
async def test_config_flow_online_sync_error_mapping_and_zero_secret_logs(
    fake_hass: FakeHass,
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret = "FLOW-SECRET-CODE-888999"

    # 1. SSRF URL -> unsafe_url
    flow = Eevee3DConfigFlow()
    flow.hass = fake_hass
    fake_hass.data[DOMAIN] = {
        "_test_session": FakeSession(lambda url, headers: FakeResponse(status=200, body={})),
        "_test_resolver": public_dns_resolver("93.184.216.34"),
    }
    res_ssrf = await flow.async_step_online_sync(
        {CONF_SYNC_URL: "http://169.254.169.254/latest/meta-data/", CONF_SYNC_CODE: secret}
    )
    assert res_ssrf["type"] == "form"
    assert res_ssrf["errors"]["base"] == "unsafe_url"

    # 2. 401 -> invalid_auth
    fake_hass.data[DOMAIN]["_test_session"] = FakeSession(lambda url, headers: FakeResponse(status=401))
    res_auth = await flow.async_step_online_sync(
        {CONF_SYNC_URL: "https://eevee.example.com/snap", CONF_SYNC_CODE: secret}
    )
    assert res_auth["errors"]["base"] == "invalid_auth"

    # 3. Bad JSON -> invalid_snapshot
    fake_hass.data[DOMAIN]["_test_session"] = FakeSession(
        lambda url, headers: FakeResponse(status=200, body=b"not-json")
    )
    res_bad = await flow.async_step_online_sync(
        {CONF_SYNC_URL: "https://eevee.example.com/snap", CONF_SYNC_CODE: secret}
    )
    assert res_bad["errors"]["base"] == "invalid_snapshot"

    # 4. Network error -> cannot_connect & zero plaintext secret in logs
    def _boom(url: str, headers: dict[str, str]) -> FakeResponse:
        raise RuntimeError(f"boom {secret}")

    fake_hass.data[DOMAIN]["_test_session"] = FakeSession(_boom)
    with caplog.at_level(logging.DEBUG):
        res_conn = await flow.async_step_online_sync(
            {CONF_SYNC_URL: "https://eevee.example.com/snap", CONF_SYNC_CODE: secret}
        )
    assert res_conn["errors"]["base"] == "cannot_connect"
    for rec in caplog.records:
        assert secret not in rec.getMessage()


@pytest.mark.asyncio
async def test_config_flow_offline_import_and_options_flow(fake_hass: FakeHass) -> None:
    snap = make_sample_snapshot(project_id="proj_local_9", project_name="离线导入户型")
    flow = Eevee3DConfigFlow()
    flow.hass = fake_hass

    bad = await flow.async_step_offline_import({CONF_SNAPSHOT_JSON: "{broken"})
    assert bad["errors"]["base"] == "invalid_snapshot"

    ok = await flow.async_step_offline_import(
        {
            CONF_SNAPSHOT_JSON: json.dumps(snap, ensure_ascii=False),
            CONF_PANEL_TITLE: "🏡 Eevee 3D 全屋",
            CONF_DEMAND_RENDER: True,
            CONF_THEME: "sunny",
        }
    )
    assert ok["type"] == "create_entry"
    assert ok["data"][CONF_MODE] == MODE_OFFLINE_IMPORT
    assert ok["data"][CONF_PROJECT_ID] == "proj_local_9"

    # OptionsFlow update
    entry = FakeConfigEntry(data=ok["data"])
    opt_flow = Eevee3DConfigFlow.async_get_options_flow(entry)
    form = await opt_flow.async_step_init()
    assert form["type"] == "form"

    saved = await opt_flow.async_step_init(
        {
            CONF_PANEL_TITLE: "🏡 全屋展厅",
            CONF_DEMAND_RENDER: False,
            CONF_THEME: "sunset",
            CONF_SCAN_INTERVAL: 15,
        }
    )
    assert saved["type"] == "create_entry"
    assert saved["data"][CONF_PANEL_TITLE] == "🏡 全屋展厅"
    assert saved["data"][CONF_DEMAND_RENDER] is False
    assert saved["data"][CONF_SCAN_INTERVAL] == 15
