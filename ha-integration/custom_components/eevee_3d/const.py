"""Constants for the Eevee 3D Home Assistant integration."""

from __future__ import annotations

DOMAIN = "eevee_3d"
INTEGRATION_VERSION = "1.0.0"

# Config / Options keys
CONF_MODE = "mode"
CONF_SYNC_URL = "sync_url"
CONF_SYNC_CODE = "sync_code"
CONF_SNAPSHOT_JSON = "snapshot_json"
CONF_ALLOW_LOCAL_NETWORK = "allow_local_network"
CONF_PANEL_TITLE = "panel_title"
CONF_PANEL_ICON = "panel_icon"
CONF_DEMAND_RENDER = "demand_render"
CONF_THEME = "theme"
CONF_SCAN_INTERVAL = "scan_interval"
CONF_PROJECT_ID = "project_id"
CONF_PROJECT_NAME = "project_name"

MODE_ONLINE_SYNC = "online_sync"
MODE_OFFLINE_IMPORT = "offline_import"

# Defaults (panel url_path is `eevee-3d-panel` so it never collides with Lovelace dashboard `eevee-3d`)
DEFAULT_PANEL_TITLE = "🏡 Eevee 3D 全屋"
DEFAULT_PANEL_ICON = "mdi:home-floor-3"
DEFAULT_PANEL_URL_PATH = "eevee-3d-panel"
DEFAULT_DEMAND_RENDER = True
DEFAULT_THEME = "night"
DEFAULT_SCAN_INTERVAL_MINUTES = 30

# HTTP routes: public static JS assets only; snapshot JSON is strictly behind authenticated API view
STATIC_WWW_URL = "/eevee_3d_static"
API_SNAPSHOT_URL = "/api/eevee_3d/snapshot"
CARD_JS_FILENAME = "eevee-3d-card.js"
PANEL_JS_FILENAME = "eevee-3d-panel.js"
SNAPSHOT_FILENAME = "snapshot.json"
CACHE_DIR_NAME = "eevee_3d_cache"

# HA Service names & rate limits
SERVICE_SYNC_NOW = "sync_now"
SYNC_MIN_INTERVAL_SEC = 5.0

# Snapshot limits & contract version
SNAPSHOT_SCHEMA_VERSION = 1
MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024  # 10 MiB hard ceiling
MAX_REDIRECT_HOPS = 3
SYNC_REQUEST_TIMEOUT_SEC = 20

# Internal hass.data keys
DATA_COORDINATORS = "coordinators"
DATA_STATIC_REGISTERED = "static_registered"
DATA_VIEW_REGISTERED = "view_registered"
DATA_PANEL_REGISTERED = "panel_registered"
DATA_SERVICE_REGISTERED = "service_registered"
