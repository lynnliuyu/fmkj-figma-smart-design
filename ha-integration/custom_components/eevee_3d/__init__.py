"""Eevee 3D Home Assistant integration entry point."""

from __future__ import annotations

import logging
from typing import Any

from .const import (
    CONF_SCAN_INTERVAL,
    DATA_COORDINATORS,
    DATA_SERVICE_REGISTERED,
    DEFAULT_SCAN_INTERVAL_MINUTES,
    DOMAIN,
    SERVICE_SYNC_NOW,
)
from .coordinator import Eevee3DCoordinator
from .panel import (
    async_register_sidebar_panel,
    async_register_static_assets,
    async_unregister_sidebar_panel,
)

_LOGGER = logging.getLogger(__name__)


async def async_setup(hass: Any, _config: dict[str, Any]) -> bool:
    """Set up domain storage (GUI Config Flow handles all user configuration)."""
    hass.data.setdefault(DOMAIN, {})
    return True


async def _async_register_services(hass: Any) -> None:
    """Register the eevee_3d.sync_now service once per Home Assistant instance."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    if domain_data.get(DATA_SERVICE_REGISTERED):
        return

    async def handle_sync_now(call: Any) -> None:
        target_entry_id = None
        if hasattr(call, "data") and isinstance(call.data, dict):
            target_entry_id = call.data.get("entry_id")

        coordinators: dict[str, Eevee3DCoordinator] = domain_data.get(DATA_COORDINATORS, {})
        if target_entry_id:
            coord = coordinators.get(str(target_entry_id))
            if coord is not None:
                await coord.async_sync_now()
            return

        for coord in list(coordinators.values()):
            await coord.async_sync_now()

    hass.services.async_register(DOMAIN, SERVICE_SYNC_NOW, handle_sync_now)
    domain_data[DATA_SERVICE_REGISTERED] = True


async def _async_unregister_services_if_empty(hass: Any) -> None:
    domain_data = hass.data.get(DOMAIN)
    if not domain_data:
        return
    coordinators: dict[str, Eevee3DCoordinator] = domain_data.get(DATA_COORDINATORS, {})
    if coordinators:
        return
    if domain_data.get(DATA_SERVICE_REGISTERED) and hasattr(hass.services, "async_remove"):
        hass.services.async_remove(DOMAIN, SERVICE_SYNC_NOW)
    domain_data[DATA_SERVICE_REGISTERED] = False


async def async_setup_entry(hass: Any, entry: Any) -> bool:
    """Set up Eevee 3D from a GUI ConfigEntry."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    coordinators: dict[str, Eevee3DCoordinator] = domain_data.setdefault(DATA_COORDINATORS, {})

    merged_config = {**entry.data, **(getattr(entry, "options", None) or {})}
    scan_minutes = int(merged_config.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_MINUTES))

    coordinator = Eevee3DCoordinator(
        hass,
        entry_id=entry.entry_id,
        config=merged_config,
        session=domain_data.get("_test_session"),
        resolve_dns=bool(domain_data.get("_resolve_dns", True)),
        resolver=domain_data.get("_test_resolver"),
        scan_interval_minutes=scan_minutes,
    )
    await coordinator.async_config_entry_first_refresh()

    coordinators[entry.entry_id] = coordinator
    await async_register_static_assets(hass, cache_dir=coordinator.cache_dir)
    await async_register_sidebar_panel(hass, merged_config)
    await _async_register_services(hass)

    if hasattr(entry, "add_update_listener") and hasattr(entry, "async_on_unload"):
        entry.async_on_unload(entry.add_update_listener(_async_update_listener))

    _LOGGER.info("Eevee 3D entry loaded: entry_id=%s", entry.entry_id)
    return True


async def _async_update_listener(hass: Any, entry: Any) -> None:
    """Reload config entry when user updates integration options in HA UI."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: Any, entry: Any) -> bool:
    """Unload an Eevee 3D ConfigEntry and clean up sidebar panel & service if none remain."""
    domain_data = hass.data.get(DOMAIN, {})
    coordinators: dict[str, Eevee3DCoordinator] = domain_data.get(DATA_COORDINATORS, {})
    coordinators.pop(entry.entry_id, None)

    if not coordinators:
        await async_unregister_sidebar_panel(hass)
        await _async_unregister_services_if_empty(hass)

    return True
