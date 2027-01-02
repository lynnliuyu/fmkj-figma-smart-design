"""GUI Config Flow & Options Flow for Eevee 3D Home Assistant integration (zero YAML)."""

from __future__ import annotations

import json
import logging
from typing import Any

from .const import (
    CONF_ALLOW_LOCAL_NETWORK,
    CONF_DEMAND_RENDER,
    CONF_MODE,
    CONF_PANEL_ICON,
    CONF_PANEL_TITLE,
    CONF_PROJECT_ID,
    CONF_PROJECT_NAME,
    CONF_SCAN_INTERVAL,
    CONF_SNAPSHOT_JSON,
    CONF_SYNC_CODE,
    CONF_SYNC_URL,
    CONF_THEME,
    DEFAULT_DEMAND_RENDER,
    DEFAULT_PANEL_ICON,
    DEFAULT_PANEL_TITLE,
    DEFAULT_SCAN_INTERVAL_MINUTES,
    DEFAULT_THEME,
    DOMAIN,
    MODE_OFFLINE_IMPORT,
    MODE_ONLINE_SYNC,
)
from .coordinator import (
    EeveeSyncAuthError,
    EeveeSyncConnectionError,
    async_fetch_eevee_snapshot,
)
from .security import (
    InvalidSnapshotError,
    UnsafeUrlError,
    redact_secrets,
    validate_snapshot_payload,
)

_LOGGER = logging.getLogger(__name__)

try:
    import voluptuous as vol
    from homeassistant import config_entries
    from homeassistant.core import callback
    from homeassistant.helpers import selector as ha_selector
except ImportError:  # pragma: no cover - allows pure Python unit tests without HA installed
    vol = None
    ha_selector = None

    def callback(func: Any) -> Any:  # type: ignore[misc]
        return func

    class _BaseConfigFlow:
        VERSION = 1

        def __init_subclass__(cls, **kwargs: Any) -> None:
            cls.domain = kwargs.get("domain", DOMAIN)

        def __init__(self) -> None:
            self.hass: Any = None
            self._unique_id: str | None = None

        async def async_set_unique_id(self, unique_id: str) -> None:
            self._unique_id = unique_id

        def _abort_if_unique_id_configured(self) -> None:
            existing = getattr(self, "_existing_unique_ids", set())
            if self._unique_id and self._unique_id in existing:
                raise AbortFlow("already_configured")

        def async_show_menu(self, *, step_id: str, menu_options: list[str]) -> dict[str, Any]:
            return {"type": "menu", "step_id": step_id, "menu_options": menu_options}

        def async_show_form(
            self,
            *,
            step_id: str,
            data_schema: Any = None,
            errors: dict[str, str] | None = None,
            description_placeholders: dict[str, str] | None = None,
        ) -> dict[str, Any]:
            return {
                "type": "form",
                "step_id": step_id,
                "data_schema": data_schema,
                "errors": errors or {},
                "description_placeholders": description_placeholders or {},
            }

        def async_create_entry(self, *, title: str, data: dict[str, Any]) -> dict[str, Any]:
            return {"type": "create_entry", "title": title, "data": data}

    class _BaseOptionsFlow:
        def __init__(self, config_entry: Any) -> None:
            self.config_entry = config_entry

        def async_show_form(
            self,
            *,
            step_id: str,
            data_schema: Any = None,
            errors: dict[str, str] | None = None,
        ) -> dict[str, Any]:
            return {"type": "form", "step_id": step_id, "data_schema": data_schema, "errors": errors or {}}

        def async_create_entry(self, *, title: str, data: dict[str, Any]) -> dict[str, Any]:
            return {"type": "create_entry", "title": title, "data": data}

    class AbortFlow(Exception):
        def __init__(self, reason: str) -> None:
            super().__init__(reason)
            self.reason = reason

    class _ConfigEntriesModule:
        ConfigFlow = _BaseConfigFlow
        OptionsFlow = _BaseOptionsFlow

    config_entries = _ConfigEntriesModule()  # type: ignore[assignment]


def _password_field_validator() -> Any:
    if ha_selector is not None and hasattr(ha_selector, "TextSelector"):
        return ha_selector.TextSelector(
            ha_selector.TextSelectorConfig(type=ha_selector.TextSelectorType.PASSWORD)
        )
    return str


def _build_online_schema(defaults: dict[str, Any] | None = None) -> Any:
    d = defaults or {}
    if vol is None:
        return {
            CONF_SYNC_URL: d.get(CONF_SYNC_URL, ""),
            CONF_SYNC_CODE: d.get(CONF_SYNC_CODE, ""),
            CONF_ALLOW_LOCAL_NETWORK: bool(d.get(CONF_ALLOW_LOCAL_NETWORK, False)),
            CONF_PANEL_TITLE: d.get(CONF_PANEL_TITLE, DEFAULT_PANEL_TITLE),
            CONF_DEMAND_RENDER: bool(d.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER)),
            CONF_THEME: d.get(CONF_THEME, DEFAULT_THEME),
        }
    return vol.Schema(
        {
            vol.Required(CONF_SYNC_URL, default=d.get(CONF_SYNC_URL, "")): str,
            vol.Optional(CONF_SYNC_CODE, default=d.get(CONF_SYNC_CODE, "")): _password_field_validator(),
            vol.Optional(CONF_ALLOW_LOCAL_NETWORK, default=bool(d.get(CONF_ALLOW_LOCAL_NETWORK, False))): bool,
            vol.Optional(CONF_PANEL_TITLE, default=d.get(CONF_PANEL_TITLE, DEFAULT_PANEL_TITLE)): str,
            vol.Optional(CONF_DEMAND_RENDER, default=bool(d.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER))): bool,
            vol.Optional(CONF_THEME, default=d.get(CONF_THEME, DEFAULT_THEME)): vol.In(
                ["night", "sunny", "sunset", "mist"]
            ),
        }
    )


def _build_offline_schema(defaults: dict[str, Any] | None = None) -> Any:
    d = defaults or {}
    if vol is None:
        return {
            CONF_SNAPSHOT_JSON: d.get(CONF_SNAPSHOT_JSON, ""),
            CONF_PANEL_TITLE: d.get(CONF_PANEL_TITLE, DEFAULT_PANEL_TITLE),
            CONF_DEMAND_RENDER: bool(d.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER)),
            CONF_THEME: d.get(CONF_THEME, DEFAULT_THEME),
        }
    return vol.Schema(
        {
            vol.Required(CONF_SNAPSHOT_JSON, default=d.get(CONF_SNAPSHOT_JSON, "")): str,
            vol.Optional(CONF_PANEL_TITLE, default=d.get(CONF_PANEL_TITLE, DEFAULT_PANEL_TITLE)): str,
            vol.Optional(CONF_DEMAND_RENDER, default=bool(d.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER))): bool,
            vol.Optional(CONF_THEME, default=d.get(CONF_THEME, DEFAULT_THEME)): vol.In(
                ["night", "sunny", "sunset", "mist"]
            ),
        }
    )


class Eevee3DConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle GUI configuration flow for Eevee 3D."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> dict[str, Any]:
        """Show setup mode selection menu: online sync or offline snapshot import."""
        if user_input is not None:
            mode = user_input.get(CONF_MODE)
            if mode == MODE_OFFLINE_IMPORT:
                return await self.async_step_offline_import()
            return await self.async_step_online_sync()

        return self.async_show_menu(
            step_id="user",
            menu_options=[MODE_ONLINE_SYNC, MODE_OFFLINE_IMPORT],
        )

    async def async_step_online_sync(self, user_input: dict[str, Any] | None = None) -> dict[str, Any]:
        """Validate Eevee sync URL + sync code using IP-pinned SSRF-safe fetch and create entry."""
        errors: dict[str, str] = {}
        if user_input is not None:
            sync_url = str(user_input.get(CONF_SYNC_URL) or "").strip()
            sync_code = str(user_input.get(CONF_SYNC_CODE) or "").strip()
            allow_local = bool(user_input.get(CONF_ALLOW_LOCAL_NETWORK, False))

            domain_data = self.hass.data.get(DOMAIN, {}) if self.hass is not None else {}
            session = domain_data.get("_test_session")
            resolve_dns = bool(domain_data.get("_resolve_dns", True))
            resolver = domain_data.get("_test_resolver")

            try:
                snapshot = await async_fetch_eevee_snapshot(
                    session,
                    sync_url,
                    sync_code,
                    allow_local_network=allow_local,
                    resolve_dns=resolve_dns,
                    resolver=resolver,
                )
            except UnsafeUrlError:
                errors["base"] = "unsafe_url"
            except EeveeSyncAuthError:
                errors["base"] = "invalid_auth"
            except InvalidSnapshotError:
                errors["base"] = "invalid_snapshot"
            except EeveeSyncConnectionError:
                errors["base"] = "cannot_connect"
            except Exception as err:
                _LOGGER.warning(
                    "Unexpected error during Eevee 3D config validation: %s",
                    redact_secrets(str(err), (sync_code,)),
                )
                errors["base"] = "unknown"
            else:
                project_id = snapshot["projectId"]
                project_name = snapshot["projectName"]
                await self.async_set_unique_id(f"{DOMAIN}_{project_id}")
                self._abort_if_unique_id_configured()

                panel_title = str(user_input.get(CONF_PANEL_TITLE) or DEFAULT_PANEL_TITLE).strip() or DEFAULT_PANEL_TITLE
                return self.async_create_entry(
                    title=project_name,
                    data={
                        CONF_MODE: MODE_ONLINE_SYNC,
                        CONF_SYNC_URL: sync_url,
                        CONF_SYNC_CODE: sync_code,
                        CONF_ALLOW_LOCAL_NETWORK: allow_local,
                        CONF_PROJECT_ID: project_id,
                        CONF_PROJECT_NAME: project_name,
                        CONF_PANEL_TITLE: panel_title,
                        CONF_PANEL_ICON: DEFAULT_PANEL_ICON,
                        CONF_DEMAND_RENDER: bool(user_input.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER)),
                        CONF_THEME: str(user_input.get(CONF_THEME) or DEFAULT_THEME),
                        CONF_SCAN_INTERVAL: DEFAULT_SCAN_INTERVAL_MINUTES,
                    },
                )

        return self.async_show_form(
            step_id=MODE_ONLINE_SYNC,
            data_schema=_build_online_schema(user_input),
            errors=errors,
        )

    async def async_step_offline_import(self, user_input: dict[str, Any] | None = None) -> dict[str, Any]:
        """Validate pasted/imported Eevee snapshot JSON for zero-cloud offline operation."""
        errors: dict[str, str] = {}
        if user_input is not None:
            raw_text = str(user_input.get(CONF_SNAPSHOT_JSON) or "").strip()
            try:
                raw_bytes = raw_text.encode("utf-8")
                decoded = json.loads(raw_text)
                snapshot = validate_snapshot_payload(decoded, raw_size_bytes=len(raw_bytes))
            except (json.JSONDecodeError, InvalidSnapshotError):
                errors["base"] = "invalid_snapshot"
            else:
                project_id = snapshot["projectId"]
                project_name = snapshot["projectName"]
                await self.async_set_unique_id(f"{DOMAIN}_{project_id}")
                self._abort_if_unique_id_configured()

                panel_title = str(user_input.get(CONF_PANEL_TITLE) or DEFAULT_PANEL_TITLE).strip() or DEFAULT_PANEL_TITLE
                return self.async_create_entry(
                    title=project_name,
                    data={
                        CONF_MODE: MODE_OFFLINE_IMPORT,
                        CONF_SNAPSHOT_JSON: json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")),
                        CONF_PROJECT_ID: project_id,
                        CONF_PROJECT_NAME: project_name,
                        CONF_PANEL_TITLE: panel_title,
                        CONF_PANEL_ICON: DEFAULT_PANEL_ICON,
                        CONF_DEMAND_RENDER: bool(user_input.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER)),
                        CONF_THEME: str(user_input.get(CONF_THEME) or DEFAULT_THEME),
                    },
                )

        return self.async_show_form(
            step_id=MODE_OFFLINE_IMPORT,
            data_schema=_build_offline_schema(user_input),
            errors=errors,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: Any) -> Eevee3DOptionsFlow:
        return Eevee3DOptionsFlow(config_entry)


class Eevee3DOptionsFlow(config_entries.OptionsFlow):
    """Allow users to tune panel title, demandRender, theme, and sync interval from HA UI."""

    def __init__(self, config_entry: Any) -> None:
        self.config_entry = config_entry

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> dict[str, Any]:
        merged = {**self.config_entry.data, **(getattr(self.config_entry, "options", None) or {})}
        if user_input is not None:
            return self.async_create_entry(
                title="",
                data={
                    CONF_PANEL_TITLE: str(user_input.get(CONF_PANEL_TITLE) or DEFAULT_PANEL_TITLE).strip() or DEFAULT_PANEL_TITLE,
                    CONF_DEMAND_RENDER: bool(user_input.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER)),
                    CONF_THEME: str(user_input.get(CONF_THEME) or DEFAULT_THEME),
                    CONF_SCAN_INTERVAL: max(5, int(user_input.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_MINUTES))),
                },
            )

        schema: Any
        if vol is None:
            schema = {
                CONF_PANEL_TITLE: merged.get(CONF_PANEL_TITLE, DEFAULT_PANEL_TITLE),
                CONF_DEMAND_RENDER: bool(merged.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER)),
                CONF_THEME: merged.get(CONF_THEME, DEFAULT_THEME),
                CONF_SCAN_INTERVAL: int(merged.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_MINUTES)),
            }
        else:
            schema = vol.Schema(
                {
                    vol.Optional(CONF_PANEL_TITLE, default=merged.get(CONF_PANEL_TITLE, DEFAULT_PANEL_TITLE)): str,
                    vol.Optional(CONF_DEMAND_RENDER, default=bool(merged.get(CONF_DEMAND_RENDER, DEFAULT_DEMAND_RENDER))): bool,
                    vol.Optional(CONF_THEME, default=merged.get(CONF_THEME, DEFAULT_THEME)): vol.In(
                        ["night", "sunny", "sunset", "mist"]
                    ),
                    vol.Optional(
                        CONF_SCAN_INTERVAL,
                        default=int(merged.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_MINUTES)),
                    ): vol.All(int, vol.Range(min=5, max=1440)),
                }
            )
        return self.async_show_form(step_id="init", data_schema=schema)
