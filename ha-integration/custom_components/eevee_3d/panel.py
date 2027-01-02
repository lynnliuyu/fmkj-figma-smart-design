"""Frontend static asset, Lovelace resource, and native sidebar panel registration for Eevee 3D."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from .const import (
    CACHE_DIR_NAME,
    CARD_JS_FILENAME,
    CONF_DEMAND_RENDER,
    CONF_PANEL_ICON,
    CONF_PANEL_TITLE,
    CONF_THEME,
    DATA_PANEL_REGISTERED,
    DATA_STATIC_REGISTERED,
    DEFAULT_DEMAND_RENDER,
    DEFAULT_PANEL_ICON,
    DEFAULT_PANEL_TITLE,
    DEFAULT_PANEL_URL_PATH,
    DEFAULT_THEME,
    DOMAIN,
    INTEGRATION_VERSION,
    PANEL_JS_FILENAME,
    SNAPSHOT_FILENAME,
    STATIC_CACHE_URL,
    STATIC_WWW_URL,
)

_LOGGER = logging.getLogger(__name__)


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
    """Mount integration www/ assets and local snapshot cache directory on HA HTTP server."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    if domain_data.get(DATA_STATIC_REGISTERED):
        return

    www_dir = Path(__file__).parent / "www"
    resolved_cache_dir = cache_dir or Path(hass.config.path(CACHE_DIR_NAME))

    await _register_static_dir(hass, STATIC_WWW_URL, www_dir, cache_headers=True)
    await _register_static_dir(hass, STATIC_CACHE_URL, resolved_cache_dir, cache_headers=False)

    await _async_register_lovelace_resource(hass)
    domain_data[DATA_STATIC_REGISTERED] = True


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
    """Register the native HA sidebar custom panel '🏡 Eevee 3D 全屋'."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    title = str(config.get(CONF_PANEL_TITLE) or DEFAULT_PANEL_TITLE)
    icon = str(config.get(CONF_PANEL_ICON) or DEFAULT_PANEL_ICON)
    demand_render = bool(config.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER))
    theme = str(config.get(CONF_THEME) or DEFAULT_THEME)

    panel_config = {
        "title": title,
        "snapshot_url": f"{STATIC_CACHE_URL}/{SNAPSHOT_FILENAME}",
        "demandRender": demand_render,
        "theme": theme,
        "version": INTEGRATION_VERSION,
    }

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
