"""End-to-end lifecycle tests: authenticated snapshot API view, multi-project isolation, panel path, admin sync_now, diagnostics."""

from __future__ import annotations

import json
import os
from pathlib import Path
from types import SimpleNamespace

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
from custom_components.eevee_3d import Unauthorized, async_setup, async_setup_entry, async_unload_entry
from custom_components.eevee_3d.const import (
    API_SNAPSHOT_URL,
    CARD_JS_FILENAME,
    CONF_DEMAND_RENDER,
    CONF_MODE,
    CONF_PANEL_TITLE,
    CONF_PROJECT_ID,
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
    STATIC_WWW_URL,
)
from custom_components.eevee_3d.diagnostics import async_get_config_entry_diagnostics
from custom_components.eevee_3d.panel import Eevee3DSnapshotView


@pytest.mark.asyncio
async def test_full_entry_setup_auth_view_admin_service_diagnostics_and_unload(fake_hass: FakeHass) -> None:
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
            CONF_SYNC_URL: "https://eevee.example.com/api/ha/snapshot?token=secret_q_99",
            CONF_SYNC_CODE: "LIFE-TOKEN-SECRET-123",
            CONF_PANEL_TITLE: DEFAULT_PANEL_TITLE,
            CONF_DEMAND_RENDER: True,
            CONF_THEME: "night",
        },
    )

    assert await async_setup_entry(fake_hass, entry) is True

    # 1. ONLY public static JS assets mounted statically — cache dir is NEVER statically exposed!
    mounted_urls = {p["url_path"] for p in fake_hass.http.static_paths}
    assert mounted_urls == {STATIC_WWW_URL}
    assert "/eevee_3d_cache" not in mounted_urls

    # 2. Authenticated HomeAssistantView registered with requires_auth=True
    assert len(fake_hass.http.views) == 1
    view = fake_hass.http.views[0]
    assert isinstance(view, Eevee3DSnapshotView)
    assert view.url == API_SNAPSHOT_URL
    assert view.requires_auth is True

    resp = await view.get(SimpleNamespace(query={"project_id": "proj_life_1"}))
    assert resp.status == 200
    assert resp.headers["Cache-Control"] == "private, no-store"
    assert json.loads(resp.body.decode("utf-8"))["projectName"] == "同步版本 v1"

    bad_resp = await view.get(SimpleNamespace(query={"project_id": "../secret"}))
    assert bad_resp.status == 400

    # 3. Lovelace card resource auto-registered
    lovelace_items = fake_hass.data["lovelace"].resources.async_items()
    assert len(lovelace_items) == 1
    assert lovelace_items[0]["res_type"] == "module"
    assert f"{STATIC_WWW_URL}/{CARD_JS_FILENAME}" in lovelace_items[0]["url"]

    # 4. Native sidebar panel registered at `eevee-3d-panel` (NEVER collides with #905 Lovelace `eevee-3d`)
    assert len(panel_custom.registered) == 1
    panel_reg = panel_custom.registered[0]
    assert panel_reg["webcomponent_name"] == "eevee-3d-panel"
    assert panel_reg["frontend_url_path"] == DEFAULT_PANEL_URL_PATH == "eevee-3d-panel"
    assert panel_reg["sidebar_title"] == DEFAULT_PANEL_TITLE
    assert panel_reg["embed_iframe"] is False
    assert panel_reg["config"]["snapshot_url"] == f"{API_SNAPSHOT_URL}?project_id=proj_life_1"
    assert panel_reg["config"]["project_id"] == "proj_life_1"
    assert panel_reg["config"]["demandRender"] is True

    # 5. sync_now enforces admin privileges and rate limiting
    assert fake_hass.services.has_service(DOMAIN, SERVICE_SYNC_NOW)
    with pytest.raises(Unauthorized):
        await fake_hass.services.async_call(DOMAIN, SERVICE_SYNC_NOW, {"entry_id": "entry_life_1"}, user_id="guest_1")
    assert call_count == 1

    await fake_hass.services.async_call(DOMAIN, SERVICE_SYNC_NOW, {"entry_id": "entry_life_1"}, user_id="admin_1")
    assert call_count == 2
    resp2 = await view.get(SimpleNamespace(query={"project_id": "proj_life_1"}))
    assert json.loads(resp2.body.decode("utf-8"))["projectName"] == "同步版本 v2"

    # Immediate rapid second call within rate-limit window is throttled
    await fake_hass.services.async_call(DOMAIN, SERVICE_SYNC_NOW, {"entry_id": "entry_life_1"}, user_id="admin_1")
    assert call_count == 2

    # 6. Diagnostics strictly redacts sync_code & URL query token
    diag = await async_get_config_entry_diagnostics(fake_hass, entry)
    diag_str = json.dumps(diag, ensure_ascii=False)
    assert "LIFE-TOKEN-SECRET-123" not in diag_str
    assert "secret_q_99" not in diag_str
    assert diag["entry"]["data"][CONF_SYNC_CODE] == "**REDACTED**"
    assert diag["coordinator"]["project_id"] == "proj_life_1"

    # 7. Clean unload removes sidebar panel, service, and snapshot view returns 404 (no stale serving)
    assert await async_unload_entry(fake_hass, entry) is True
    assert DEFAULT_PANEL_URL_PATH in frontend.removed
    assert not fake_hass.services.has_service(DOMAIN, SERVICE_SYNC_NOW)
    after_unload = await view.get(SimpleNamespace(query={"project_id": "proj_life_1"}))
    assert after_unload.status == 404


@pytest.mark.asyncio
async def test_multi_project_isolation_and_symlink_protection_in_snapshot_view(
    fake_hass: FakeHass,
    tmp_path: Path,
) -> None:
    snap_a = make_sample_snapshot(project_id="proj_a", project_name="项目 A · 110㎡")
    snap_b = make_sample_snapshot(project_id="proj_b", project_name="项目 B · 180㎡")
    panel_custom = FakePanelCustomModule()
    fake_hass.data[DOMAIN] = {"_panel_custom_module": panel_custom}

    entry_a = FakeConfigEntry(
        entry_id="e_a",
        data={
            CONF_MODE: MODE_OFFLINE_IMPORT,
            CONF_PROJECT_ID: "proj_a",
            CONF_SNAPSHOT_JSON: json.dumps(snap_a, ensure_ascii=False),
        },
    )
    entry_b = FakeConfigEntry(
        entry_id="e_b",
        data={
            CONF_MODE: MODE_OFFLINE_IMPORT,
            CONF_PROJECT_ID: "proj_b",
            CONF_SNAPSHOT_JSON: json.dumps(snap_b, ensure_ascii=False),
        },
    )

    assert await async_setup_entry(fake_hass, entry_a) is True
    assert await async_setup_entry(fake_hass, entry_b) is True

    view = fake_hass.http.views[0]
    resp_a = await view.get(SimpleNamespace(query={"project_id": "proj_a"}))
    resp_b = await view.get(SimpleNamespace(query={"project_id": "proj_b"}))
    resp_default = await view.get(SimpleNamespace(query={}))

    assert resp_a.status == 200 and json.loads(resp_a.body)["projectName"] == "项目 A · 110㎡"
    assert resp_b.status == 200 and json.loads(resp_b.body)["projectName"] == "项目 B · 180㎡"
    assert resp_default.status == 200 and json.loads(resp_default.body)["projectName"] == "项目 B · 180㎡"

    # Symlink placed in cache directory must be blocked (403)
    cache_dir = Path(fake_hass.config.path("eevee_3d_cache"))
    outside = tmp_path / "secret.txt"
    outside.write_text("top-secret", encoding="utf-8")
    os.symlink(outside, cache_dir / "snapshot_evil_link.json")
    sym_resp = await view.get(SimpleNamespace(query={"project_id": "evil_link"}))
    assert sym_resp.status == 403
