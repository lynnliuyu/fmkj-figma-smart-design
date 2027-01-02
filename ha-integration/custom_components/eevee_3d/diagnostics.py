"""Diagnostics support for Eevee 3D (strictly redacts sync codes, tokens, and private floorplan JSON)."""

from __future__ import annotations

from typing import Any

from .const import (
    CONF_SNAPSHOT_JSON,
    CONF_SYNC_CODE,
    CONF_SYNC_URL,
    DATA_COORDINATORS,
    DOMAIN,
)
from .security import redact_secrets

TO_REDACT = {CONF_SYNC_CODE, CONF_SNAPSHOT_JSON}


async def async_get_config_entry_diagnostics(hass: Any, entry: Any) -> dict[str, Any]:
    """Return redacted diagnostics for a config entry (never exposes sync codes or raw floorplan payloads)."""
    raw_data = dict(getattr(entry, "data", {}) or {})
    secret = str(raw_data.get(CONF_SYNC_CODE) or "")

    redacted_entry: dict[str, Any] = {}
    for key, value in raw_data.items():
        if key in TO_REDACT:
            redacted_entry[key] = "**REDACTED**" if value else ""
        elif key == CONF_SYNC_URL and isinstance(value, str):
            redacted_entry[key] = redact_secrets(value, (secret,))
        else:
            redacted_entry[key] = value

    domain_data = hass.data.get(DOMAIN, {}) if hass is not None else {}
    coord = domain_data.get(DATA_COORDINATORS, {}).get(getattr(entry, "entry_id", ""))
    snapshot = getattr(coord, "data", None) if coord is not None else None

    return {
        "entry": {
            "entry_id": getattr(entry, "entry_id", ""),
            "data": redacted_entry,
            "options": dict(getattr(entry, "options", {}) or {}),
        },
        "coordinator": {
            "loaded": snapshot is not None,
            "project_id": snapshot.get("projectId") if isinstance(snapshot, dict) else None,
            "binding_count": len(snapshot.get("bindings", [])) if isinstance(snapshot, dict) else 0,
            "updated_at": snapshot.get("updatedAt") if isinstance(snapshot, dict) else None,
        },
    }
