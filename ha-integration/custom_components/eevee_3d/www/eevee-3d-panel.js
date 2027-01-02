import "./eevee-3d-card.js";

/**
 * Native Home Assistant custom sidebar panel host (`<eevee-3d-panel>`).
 * Mounts `<eevee-3d-card data-panel-mode>` full-bleed inside the HA sidebar view
 * and forwards Home Assistant's live `hass` object directly with zero iframe/login overhead.
 */
class Eevee3dPanelElement extends HTMLElement {
  constructor() {
    super();
    this._hass = null;
    this._panel = null;
    this._card = null;
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          width: 100%;
          height: 100%;
          min-height: 100vh;
          box-sizing: border-box;
          background: #0d1016;
        }
        eevee-3d-card {
          display: block;
          width: 100%;
          height: 100%;
        }
      </style>
    `;
  }

  set panel(panel) {
    this._panel = panel;
    this._ensureCard();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._card) {
      this._card.hass = hass;
    } else {
      this._ensureCard();
    }
  }

  connectedCallback() {
    this._ensureCard();
  }

  disconnectedCallback() {
    if (this._card && this._card.parentNode) {
      this._card.parentNode.removeChild(this._card);
    }
    this._card = null;
  }

  _ensureCard() {
    if (!this.isConnected) return;
    if (!this._card) {
      const card = document.createElement("eevee-3d-card");
      card.setAttribute("data-panel-mode", "true");
      // 注入 hass 在 appendChild / setConfig 之前，确保首次快照请求直接走 hass.fetchWithAuth（零首屏 401 竞态）
      if (this._hass) {
        card.hass = this._hass;
      }
      this.shadowRoot.appendChild(card);
      this._card = card;
    } else if (this._hass && !this._card.hass) {
      this._card.hass = this._hass;
    }
    const cfg = (this._panel && this._panel.config) || {};
    const cardConfig = {
      type: "custom:eevee-3d-card",
      title: cfg.title || "🏡 Eevee 3D 全屋",
      snapshot_url: cfg.snapshot_url || "/api/eevee_3d/snapshot",
      demandRender: cfg.demandRender !== false,
      theme: cfg.theme || "night",
      wallMode: cfg.wallMode || "cutaway",
      disable_remote_glbs: true,
    };
    if (cfg.project_id) {
      cardConfig.project_id = cfg.project_id;
    }
    this._card.setConfig(cardConfig);
    if (this._hass) {
      this._card.hass = this._hass;
    }
  }
}

if (!customElements.get("eevee-3d-panel")) {
  customElements.define("eevee-3d-panel", Eevee3dPanelElement);
}
