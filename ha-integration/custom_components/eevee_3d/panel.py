"""Frontend static JS assets, authenticated snapshot API view, Lovelace resource, and native sidebar panel."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any
from urllib.parse import quote

from .const import (
    API_SNAPSHOT_URL,
    CACHE_DIR_NAME,
    CARD_JS_FILENAME,
    CONF_DEMAND_RENDER,
    CONF_PANEL_ICON,
    CONF_PANEL_TITLE,
    CONF_PROJECT_ID,
    CONF_THEME,
    DATA_COORDINATORS,
    DATA_PANEL_REGISTERED,
    DATA_STATIC_REGISTERED,
    DATA_VIEW_REGISTERED,
    DEFAULT_DEMAND_RENDER,
    DEFAULT_PANEL_ICON,
    DEFAULT_PANEL_TITLE,
    DEFAULT_PANEL_URL_PATH,
    DEFAULT_THEME,
    DOMAIN,
    INTEGRATION_VERSION,
    MAX_SNAPSHOT_BYTES,
    PANEL_JS_FILENAME,
    SNAPSHOT_FILENAME,
    STATIC_WWW_URL,
)
from .security import (
    InvalidSnapshotError,
    UnsafePathError,
    read_safe_cache_bytes,
    safe_project_snapshot_filename,
)

_LOGGER = logging.getLogger(__name__)

try:
    from aiohttp import web
    from homeassistant.components.http import HomeAssistantView
except ImportError:  # pragma: no cover - allows pure-Python unit testing without HA installed
    web = None

    class HomeAssistantView:  # type: ignore[no-redef]
        """Minimal compatible fallback view when homeassistant is not installed."""

        url: str = ""
        name: str = ""
        requires_auth: bool = True


class _FallbackResponse:
    """Lightweight HTTP response returned when aiohttp.web is unavailable in pure-Python tests."""

    def __init__(
        self,
        *,
        status: int = 200,
        body: bytes = b"",
        content_type: str = "application/json",
        headers: dict[str, str] | None = None,
    ) -> None:
        self.status = status
        self.body = body
        self.content_type = content_type
        self.headers = dict(headers or {})


def _make_response(
    *,
    status: int,
    body: bytes,
    content_type: str = "application/json",
    headers: dict[str, str] | None = None,
) -> Any:
    if web is not None:
        return web.Response(
            status=status,
            body=body,
            content_type=content_type,
            headers=headers,
        )
    return _FallbackResponse(status=status, body=body, content_type=content_type, headers=headers)


class Eevee3DSnapshotView(HomeAssistantView):
    """Authenticated HA HTTP API serving local Eevee 3D snapshot cache (`requires_auth = True`)."""

    url = API_SNAPSHOT_URL
    name = "api:eevee_3d:snapshot"
    requires_auth = True

    def __init__(self, hass: Any, *, default_cache_dir: Path | None = None) -> None:
        self._hass = hass
        self._default_cache_dir = default_cache_dir

    def _resolve_cache_dirs(self) -> list[Path]:
        dirs: list[Path] = []
        seen: set[str] = set()
        domain_data = self._hass.data.get(DOMAIN, {}) if self._hass is not None else {}
        if DATA_COORDINATORS in domain_data:
            coordinators = domain_data[DATA_COORDINATORS]
            # Once all config entries are unloaded, refuse to serve stale cached snapshots (return 404).
            if not coordinators:
                return []
            for coord in coordinators.values():
                cdir = getattr(coord, "cache_dir", None)
                if cdir is not None:
                    key = str(cdir)
                    if key not in seen:
                        seen.add(key)
                        dirs.append(Path(cdir))
        if self._default_cache_dir is not None:
            key = str(self._default_cache_dir)
            if key not in seen:
                seen.add(key)
                dirs.append(self._default_cache_dir)
        if self._hass is not None and hasattr(self._hass, "config"):
            fallback = Path(self._hass.config.path(CACHE_DIR_NAME))
            key = str(fallback)
            if key not in seen:
                seen.add(key)
                dirs.append(fallback)
        return dirs

    async def get(self, request: Any) -> Any:
        query = getattr(request, "query", None) or {}
        raw_project_id = str(query.get("project_id") or "").strip()

        try:
            target_filename = safe_project_snapshot_filename(raw_project_id or None)
        except UnsafePathError:
            return _make_response(
                status=400,
                body=b'{"error":"invalid_project_id"}',
                headers={"Cache-Control": "private, no-store"},
            )

        cache_dirs = self._resolve_cache_dirs()

        def _load_bytes() -> bytes | None:
            for cdir in cache_dirs:
                data = read_safe_cache_bytes(cdir, target_filename, max_bytes=MAX_SNAPSHOT_BYTES)
                if data is not None:
                    return data
            if not raw_project_id:
                for cdir in cache_dirs:
                    data = read_safe_cache_bytes(cdir, SNAPSHOT_FILENAME, max_bytes=MAX_SNAPSHOT_BYTES)
                    if data is not None:
                        return data
            return None

        try:
            if self._hass is not None and hasattr(self._hass, "async_add_executor_job"):
                payload_bytes = await self._hass.async_add_executor_job(_load_bytes)
            else:
                payload_bytes = _load_bytes()
        except UnsafePathError:
            return _make_response(
                status=403,
                body=b'{"error":"unsafe_cache_path"}',
                headers={"Cache-Control": "private, no-store"},
            )
        except InvalidSnapshotError:
            return _make_response(
                status=413,
                body=b'{"error":"snapshot_too_large"}',
                headers={"Cache-Control": "private, no-store"},
            )

        if payload_bytes is None:
            return _make_response(
                status=404,
                body=b'{"error":"snapshot_not_found"}',
                headers={"Cache-Control": "private, no-store"},
            )

        return _make_response(
            status=200,
            body=payload_bytes,
            content_type="application/json",
            headers={"Cache-Control": "private, no-store"},
        )


async def _register_static_dir(hass: Any, url_path: str, local_dir: Path, *, cache_headers: bool) -> None:
    """Register static HTTP path supporting both HA 2024.7+ async API and legacy sync API."""
    local_dir.mkdir(parents=True, exist_ok=True)
    http = getattr(hass, "http", None)
    if http is None:
        return

    if hasattr(http, "async_register_static_paths"):
        try:
            from homeassistant.components.http import StaticPathConfig

            await http.async_register_static_paths(
                [StaticPathConfig(url_path, str(local_dir), cache_headers=cache_headers)]
            )
            return
        except ImportError:
            await http.async_register_static_paths(
                [{"url_path": url_path, "path": str(local_dir), "cache_headers": cache_headers}]
            )
            return

    if hasattr(http, "register_static_path"):
        http.register_static_path(url_path, str(local_dir), cache_headers)


async def async_register_static_assets(hass: Any, *, cache_dir: Path | None = None) -> None:
    """Mount public JS bundle assets and register authenticated snapshot API view (NEVER expose cache statically)."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    if not domain_data.get(DATA_STATIC_REGISTERED):
        www_dir = Path(__file__).parent / "www"
        await _register_static_dir(hass, STATIC_WWW_URL, www_dir, cache_headers=True)
        await _async_register_lovelace_resource(hass)
        domain_data[DATA_STATIC_REGISTERED] = True

    if not domain_data.get(DATA_VIEW_REGISTERED):
        http = getattr(hass, "http", None)
        if http is not None and hasattr(http, "register_view"):
            view = Eevee3DSnapshotView(hass, default_cache_dir=cache_dir)
            http.register_view(view)
            domain_data[DATA_VIEW_REGISTERED] = True


async def _async_register_lovelace_resource(hass: Any) -> None:
    """Auto-register eevee-3d-card.js as a Lovelace module resource when storage mode is active."""
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return

    resources = getattr(lovelace, "resources", None)
    if resources is None and isinstance(lovelace, dict):
        resources = lovelace.get("resources")
    if resources is None:
        return

    resource_url = f"{STATIC_WWW_URL}/{CARD_JS_FILENAME}?v={INTEGRATION_VERSION}"
    base_prefix = f"{STATIC_WWW_URL}/{CARD_JS_FILENAME}"

    try:
        items = resources.async_items() if hasattr(resources, "async_items") else []
        for item in items:
            existing_url = str(item.get("url", "")) if isinstance(item, dict) else ""
            if existing_url.startswith(base_prefix):
                if existing_url != resource_url and hasattr(resources, "async_update_item"):
                    await resources.async_update_item(
                        item["id"], {"res_type": "module", "url": resource_url}
                    )
                return

        if hasattr(resources, "async_create_item"):
            await resources.async_create_item({"res_type": "module", "url": resource_url})
            _LOGGER.info("Registered Lovelace card resource: %s", resource_url)
    except Exception as err:
        _LOGGER.debug("Skipping automatic Lovelace resource registration: %s", err)


async def async_register_sidebar_panel(hass: Any, config: dict[str, Any]) -> None:
    """Register the native HA sidebar custom panel '🏡 Eevee 3D 全屋' at url_path='eevee-3d-panel'."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    title = str(config.get(CONF_PANEL_TITLE) or DEFAULT_PANEL_TITLE)
    icon = str(config.get(CONF_PANEL_ICON) or DEFAULT_PANEL_ICON)
    demand_render = bool(config.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER))
    theme = str(config.get(CONF_THEME) or DEFAULT_THEME)
    project_id = str(config.get(CONF_PROJECT_ID) or "").strip()

    snapshot_url = (
        f"{API_SNAPSHOT_URL}?project_id={quote(project_id, safe='')}"
        if project_id
        else API_SNAPSHOT_URL
    )

    panel_config: dict[str, Any] = {
        "title": title,
        "snapshot_url": snapshot_url,
        "demandRender": demand_render,
        "theme": theme,
        "version": INTEGRATION_VERSION,
    }
    if project_id:
        panel_config["project_id"] = project_id

    try:
        from homeassistant.components import panel_custom
    except ImportError:
        panel_custom = domain_data.get("_panel_custom_module")
        if panel_custom is None:
            return

    if domain_data.get(DATA_PANEL_REGISTERED):
        await async_unregister_sidebar_panel(hass)

    await panel_custom.async_register_panel(
        hass,
        webcomponent_name="eevee-3d-panel",
        frontend_url_path=DEFAULT_PANEL_URL_PATH,
        module_url=f"{STATIC_WWW_URL}/{PANEL_JS_FILENAME}?v={INTEGRATION_VERSION}",
        sidebar_title=title,
        sidebar_icon=icon,
        embed_iframe=False,
        trust_external=False,
        require_admin=False,
        config=panel_config,
    )
    domain_data[DATA_PANEL_REGISTERED] = True
    _LOGGER.info("Registered Home Assistant sidebar panel: %s", DEFAULT_PANEL_URL_PATH)


async def async_unregister_sidebar_panel(hass: Any) -> None:
    """Remove the Eevee 3D sidebar panel when all config entries are unloaded."""
    domain_data = hass.data.get(DOMAIN)
    if not domain_data or not domain_data.get(DATA_PANEL_REGISTERED):
        return

    try:
        from homeassistant.components import frontend
    except ImportError:
        frontend = domain_data.get("_frontend_module")

    if frontend is not None and hasattr(frontend, "async_remove_panel"):
        frontend.async_remove_panel(hass, DEFAULT_PANEL_URL_PATH)

    domain_data[DATA_PANEL_REGISTERED] = False
