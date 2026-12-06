# FloorPlan 3D White-Model Studio 架构与 Eevee 对接指南

本文档面向 **FloorPlan 3D 数字孪生白模引擎** 的后续迭代与 **Eevee 智能家居系统** 对接，梳理当前代码架构、三种接入方式、双向通信协议、Q 版 / `.glb` 资产热替换流程，以及待共同拍板的关键接入事项。

---

## 1. 总体架构分层图

系统采用 **「纯数据编译层 + 参数化/GLB 双轨资产 + Three.js 智控渲染 + 无头 SDK 协议桥」** 分层设计，使 3D 渲染与上层 UI 框架（React / Vue / Electron / iframe）彻底解耦：

```mermaid
flowchart LR
    AI["平面图识图 AI / 外部户型数据<br/>(FloorPlanSpec JSON · 单位 mm)"]
    CORE["国标与空间引擎 (core/)<br/>standards.ts · schema.ts · placementSolver.ts<br/>validator.ts · sceneCompiler.ts · wallBuilder.ts"]
    ASSETS["参数化 / GLB 双轨资产库 (assets/ + core/)<br/>assets/registry.ts (标准白模资产)<br/>assetCatalogConfig.ts · glbAdapter.ts · materials.ts"]
    RENDER["3D 渲染与智控光效 (viewer/ + smart/)<br/>FloorPlanViewport.tsx · SmartControlPanel.tsx · HudOverlay.tsx<br/>smartHomeEngine.ts · smartEffects3D.ts · eeveeBridge.ts"]
    SDK["无头 SDK 与 Eevee 传输桥 (sdk/ + eevee/)<br/>FloorPlanStudioEngine.ts<br/>protocol.ts · entityBinding.ts · transports.ts"]
    EEVEE["Eevee 主工程 / 设备网关<br/>(React / Electron / WebSocket / MQTT / HA)"]

    AI -->|"buildCompactAiManifest() 字典约束"| CORE
    CORE -->|"CompiledFloorPlan (坐标/标高/校验)"| ASSETS
    ASSETS -->|"0ms 程序化白模 + 异步 GLB 归一化替换"| RENDER
    CORE -->|"roomMetrics / resolvedItems"| RENDER
    RENDER <-->|"dispatchUserIntent / applyAuthoritativeCommands"| SDK
    SDK <-->|"EeveeInboundMessage / EeveeOutboundMessage"| EEVEE
```

### 各层核心职责速览

| 目录 | 核心模块 | 职责说明 |
| :--- | :--- | :--- |
| `src/core/` | `standards.ts`, `schema.ts`, `placementSolver.ts`, `validator.ts`, `sceneCompiler.ts` | 中国住宅建装/强弱电国标（SSOT，全量 mm）、Zod Schema 与 AI 精简字典导出、4 种空间锚点求解（`wall_attach` / `corner_attach` / `relative_to` / `world`）、防穿模与规范校验、Two-Phase 编译。 |
| `src/presets/` | `roomPresets.ts`, `index.ts` | 空间套组（Zones）一键展开，让识图 AI 无需计算家具散点坐标即可完成整屋布置（如 `compactPresetApt.ts`）。 |
| `src/assets/` | `livingDining.ts`, `bedroomStudy.ts`, `kitchenBath.ts`, `mep.ts`, `registry.ts` | ≥48 项国标尺寸参数化低多边形白模资产，统一遵循 `pivotY`（`bottom`/`center`/`top`）与 `pivotZ`（`back`/`center`，`+Z` 朝向室内）规范。 |
| `src/core/` | `materials.ts`, `assetCatalogConfig.ts`, `glbAdapter.ts` | 4 种氛围主题（`night` / `mist` / `sunny` / `sunset`）、54% 磨砂玻璃墙体与奶白微半透家具材质、Q 版风格配置与外部 `.glb` 归一化热替换。 |
| `src/smart/` | `smartHomeEngine.ts`, `smartEffects3D.ts`, `eeveeBridge.ts` | 从任意 `CompiledFloorPlan` 零配置自动派生灯光、踢脚线灯带、窗帘、空调、电视、门锁、门窗磁、摄像头视锥、人体存在雷达、烟感/水浸告警及房间温湿度与功耗遥测。 |
| `src/viewer/` | `FloorPlanViewport.tsx`, `SmartControlPanel.tsx`, `HudOverlay.tsx`, `CatalogViewport.tsx` | Three.js 场景宿主、屋顶温度悬浮胶囊（`rooftop-temp-pill`）、智控中控台、HUD 工具栏与标准资产展厅。 |
| `src/sdk/` & `src/eevee/` | `FloorPlanStudioEngine.ts`, `protocol.ts`, `entityBinding.ts` | 无头状态与传输桥：管理双向设备 ID 映射、乐观/权威双同步模式、入站协议 Zod 校验与出站事件分发。 |

---

## 2. Eevee 项目三种对接方式

### 方式 A：直接作为 React 组件 / 无头 SDK 嵌入（推荐同构前端集成）

适合 Eevee 本身就是 React（或 Vite / Next / Electron Renderer）同构前端工程的场景，零序列化开销、类型安全：

1. 直接使用 `FloorPlanStudioEngine`（位于 `src/sdk/FloorPlanStudioEngine.ts`）管理状态与传输适配器；
2. 用 `engine.subscribe(setSnap)` 驱动 `FloorPlanViewport` 和（可选的）`SmartControlPanel`；
3. Eevee 侧将自研的本地状态总线封装为 `EeveeTransportAdapter`（实现 `name`、`connect(onInbound)`、`send(message)`、`disconnect()`），或直接调用 `engine.handleInboundMessage(...)` / `engine.receiveRawMessage(...)`。

```ts
import { FloorPlanStudioEngine, type EeveeTransportAdapter } from './sdk/FloorPlanStudioEngine';
import { DEMO_FLOOR_PLANS } from './demos';

const engine = new FloorPlanStudioEngine({
  initialPlan: DEMO_FLOOR_PLANS[0],
  initialScene: 'home',
  initialTheme: 'night',
  syncMode: 'authoritative', // 真实硬件建议由 Eevee 回执确认状态
  bindings: {
    light_living_room: 'light.living_main',
    curtain_WIN_LIVING: 'cover.living_curtain',
  },
});

const localAdapter: EeveeTransportAdapter = {
  name: 'eevee-in-app',
  connect(onInbound) {
    // 订阅 Eevee 内部 Store / EventBus，收到变更后回调 onInbound(msg)
  },
  send(outboundMsg) {
    // 接收 twin:ready / twin:entities_discovered / twin:device_intent
  },
  disconnect() {},
};

engine.connectTransport(localAdapter);
```

### 方式 B：Iframe / Electron WebView + `PostMessageTransport`

适合 Eevee 主应用与 3D 白模工作室独立部署、通过 `<iframe src="...">` 或 Electron `<webview>` 沙箱隔离集成的场景：

- **传输层**：使用 `src/eevee/transports.ts` 中的 `PostMessageTransport`（实现 `EeveeTransportAdapter`），支持配置 `targetOrigin`、`allowedOrigins` 白名单校验，以及自动过滤仅处理 `kind` 以 `'eevee:'` 开头的入站消息。

```ts
import { PostMessageTransport } from './eevee/transports';

const transport = new PostMessageTransport({
  targetOrigin: 'https://eevee.example.com',
  allowedOrigins: ['https://eevee.example.com'],
});
engine.connectTransport(transport);
```

- **典型时序**：
  1. 3D 子页加载后 `connectTransport` 自动向宿主发送 `twin:ready` 与全量可绑定槽位 `twin:entities_discovered`；
  2. Eevee 宿主匹配设备后下发 `eevee:init_plan`（可选）与 `eevee:bind_entities`；
  3. 宿主实时推送 `eevee:state_patch` 与 `eevee:telemetry_override`；
  4. 用户点击 3D 房间或面板开关时，子页发出 `twin:device_intent`（ID 已自动转译为 Eevee 外部 ID）。

### 方式 C：独立页面 + `WebSocketTransport` 直连 Eevee 网关

适合独立大屏、平板中控或独立浏览器标签页直接连接 Eevee 后端网关：

- **URL 参数直连（`?ws=ws://...`）**：启动独立页面时可通过查询参数指定网关地址（例如 `http://localhost:5173/?ws=ws://127.0.0.1:8765/eevee-3d`），读取 `ws` 参数后挂载 `WebSocketTransport`（支持断线前消息队列缓存 `maxQueueSize` 与指数退避重连 `initialRetryMs` / `maxRetryMs`）；本地无后端时也可切换到 `MockLocalTransport` 调试：

```ts
import { MockLocalTransport, WebSocketTransport } from './eevee/transports';

const wsUrl = new URLSearchParams(window.location.search).get('ws');
const transport = wsUrl
  ? new WebSocketTransport({
      url: wsUrl,
      reconnect: true,
      initialRetryMs: 1000,
      maxRetryMs: 30_000,
      onStatusChange: (status) => console.debug('[eevee-ws]', status),
    })
  : new MockLocalTransport();

engine.connectTransport(transport);
```
- **控制台快捷调试桥（`window.__EEVEE_3D__`）**：当前 `src/App.tsx` 已在 `window.__EEVEE_3D__` 暴露了轻量前端调试桥，可直接在浏览器 DevTools Console 中推入 `EeveeDeviceCommand` 验证 3D 渲染与光效响应：

```js
// 查看当前全屋智能状态
window.__EEVEE_3D__.getState();

// 切换影院场景
window.__EEVEE_3D__.dispatch({ type: 'scene', sceneId: 'cinema' });

// 控制单路灯光亮度与色温
window.__EEVEE_3D__.dispatch({
  type: 'light',
  id: 'light_living_room',
  on: true,
  brightness: 65,
  kelvin: 3200,
});

// 模拟厨房水浸告警
window.__EEVEE_3D__.dispatch({
  type: 'security.hazard',
  id: 'leak_kitchen',
  triggered: true,
});
```

---

## 3. Eevee 双向协议速查表（`protocol: "1.0"`）

协议定义见 `src/eevee/protocol.ts`，入站消息统一通过 `parseEeveeInboundMessage(raw)` 进行 Zod 运行时校验。

### 3.1 入站消息（Eevee -> 3D 孪生）

| `kind` | 用途 | 说明 |
| :--- | :--- | :--- |
| `eevee:init_plan` | 下发/切换户型 JSON | 可选附带 `bindings` 初始化映射表；自动触发重新编译与 `twin:ready` |
| `eevee:bind_entities` | 绑定真实设备 ID | `bindings` 为 `{ [twinEntityId]: externalEntityId }` |
| `eevee:state_patch` | 推送设备实时状态 | `commands` 数组（至少 1 条），`id` 支持传外部 Eevee ID 或内部 `twinEntityId` |
| `eevee:telemetry_override` | 覆盖真实环境遥测与电表 | 覆盖房间温湿度/PM2.5（直接驱动屋顶温度胶囊）及 `totalPowerW` / `todayEnergyKwh` |
| `eevee:camera_focus` | 远程聚焦镜头 | 指定 `roomId` 与/或 `preset`（`'iso' \| 'perspective' \| 'top'`） |
| `eevee:set_mood` | 切换场景视觉氛围 | 切换 `theme`（`'night' \| 'mist' \| 'sunny' \| 'sunset'`）及 `translucentMode` |
| `eevee:command_ack` | 设备控制回执确认 | `requestId` + `ok: boolean` + 可选 `error`，用于 `optimistic_confirmed` 模式下核销待确认态或在失败时自动回滚 |

#### 精简 JSON 示例

1. **`eevee:init_plan`**
```json
{
  "protocol": "1.0",
  "kind": "eevee:init_plan",
  "plan": {
    "meta": { "id": "eevee_home_01", "name": "示例住宅", "unit": "mm" },
    "walls": [{ "id": "W_N", "start": [0, 0], "end": [6000, 0], "type": "exterior" }],
    "openings": [],
    "rooms": [
      {
        "id": "living_room",
        "name": "客厅",
        "type": "living",
        "polygon": [[120, 120], [5880, 120], [5880, 4880], [120, 4880]]
      }
    ],
    "items": []
  },
  "bindings": {
    "light_living_room": "eevee.light.living_main"
  }
}
```

2. **`eevee:bind_entities`**
```json
{
  "protocol": "1.0",
  "kind": "eevee:bind_entities",
  "bindings": {
    "light_living_room": "eevee.light.living_main",
    "curtain_WIN_LIVING": "eevee.cover.living_sheer",
    "ac_central_living_room": "eevee.climate.living_ac",
    "climate_living_room": "eevee.sensor.living_env"
  }
}
```

3. **`eevee:state_patch`**
```json
{
  "protocol": "1.0",
  "kind": "eevee:state_patch",
  "commands": [
    { "type": "light", "id": "eevee.light.living_main", "on": true, "brightness": 78, "kelvin": 3600 },
    { "type": "curtain", "id": "eevee.cover.living_sheer", "openPercent": 65 },
    { "type": "ac", "id": "eevee.climate.living_ac", "on": true, "mode": "cool", "targetTemp": 24 },
    { "type": "security.arm", "armMode": "home_armed" }
  ]
}
```
> **支持的 `commands[].type` 全集**：`scene`、`light`、`baseboard`、`curtain`、`ac`、`tv`、`security.arm`、`security.lock`、`security.contact`、`security.camera`、`security.presence`、`security.hazard`。

4. **`eevee:telemetry_override`**
```json
{
  "protocol": "1.0",
  "kind": "eevee:telemetry_override",
  "totalPowerW": 1280,
  "todayEnergyKwh": 10.6,
  "hourlyEnergySeries": [0.4, 0.35, 0.52, 0.88, 1.15, 0.94, 1.42, 1.18],
  "rooms": {
    "living_room": { "tempC": 23.4, "humidityPct": 46, "pm25": 8 },
    "eevee.sensor.master_env": { "tempC": 24.1, "humidityPct": 51 }
  }
}
```
> 提示：`rooms` 的 key 可直接传 `roomId`（如 `living_room`）、`climate_<roomId>`，或已在 `bindings` 中绑定到 `climate_<roomId>` 的外部传感器 ID（如 `eevee.sensor.master_env`）。

5. **`eevee:camera_focus`**
```json
{
  "protocol": "1.0",
  "kind": "eevee:camera_focus",
  "roomId": "living_room",
  "preset": "perspective"
}
```

6. **`eevee:set_mood`**
```json
{
  "protocol": "1.0",
  "kind": "eevee:set_mood",
  "theme": "mist",
  "translucentMode": true
}
```

---

### 3.2 出站事件（3D 孪生 -> Eevee）

1. **`twin:ready`**（建立传输连接或加载新户型时自动发出）
```json
{
  "protocol": "1.0",
  "kind": "twin:ready",
  "planId": "reference_residence_110",
  "entityCount": 37
}
```

2. **`twin:entities_discovered`**（握手及 `setEntityBindings` 后自动发出全量可绑槽位）
```json
{
  "protocol": "1.0",
  "kind": "twin:entities_discovered",
  "planId": "reference_residence_110",
  "entities": [
    {
      "twinEntityId": "light_living_room",
      "domain": "light",
      "roomId": "living_room",
      "roomName": "客厅",
      "name": "客厅主灯",
      "capabilities": ["on_off", "brightness", "color_temp_kelvin"],
      "boundExternalId": "eevee.light.living_main"
    },
    {
      "twinEntityId": "meter_whole_home",
      "domain": "power_meter",
      "roomId": "all",
      "roomName": "全屋",
      "name": "全屋实时电表",
      "capabilities": ["power_w", "today_kwh", "hourly_series"]
    }
  ]
}
```
> 自动发现覆盖的 `domain`：`baseboard`、`light`、`curtain`、`ac`、`tv`、`lock`、`contact`、`camera`、`presence`、`hazard`、`climate_sensor`、`power_meter`。

3. **`twin:device_intent`**（用户操作 3D 控件后触发；`command.id` 已自动映射为外部 Eevee ID）
```json
{
  "protocol": "1.0",
  "kind": "twin:device_intent",
  "requestId": "req_1",
  "timestamp": 1765000000000,
  "command": {
    "type": "light",
    "id": "eevee.light.living_main",
    "on": true,
    "brightness": 85
  },
  "twinEntityId": "light_living_room",
  "externalEntityId": "eevee.light.living_main"
}
```
> 同步模式差异：
> - **`optimistic_confirmed`（默认推荐：先触发动效 + 回执确认/回滚）**：用户操作时 0ms 立即触发 3D 灯光/窗帘/空调动效，并记录对应设备回滚基线；收到 Eevee/HA 返回的 `eevee:command_ack`（`ok: true`）或对应实体的 `eevee:state_patch` 后核销；若 `ok: false` 或超过 `ackTimeoutMs`（默认 5000ms）无回执，则仅回滚该设备切片并弹出提示。
> - **`optimistic`（纯乐观模式）**：立即本地生效并上报（无超时回滚）。
> - **`authoritative`（严格权威模式）**：仅发出 `twin:device_intent`，直到收到真实 `eevee:state_patch` 才变化。

*(此外在交互时还会按需发出轻量通知事件：`twin:room_selected` 与 `twin:item_selected`。)*

---

## 4. 模型风格与 Q 版 `.glb` 热替换指南

系统原生采用 **双轨模型架构**：首帧 **0ms 同步渲染**程序化几何白模，同时支持后台异步加载外部精细 Q 版 / CC0 `.glb` 模型并无感热替换。

### 4.1 视觉风格与配置中心（`src/core/assetCatalogConfig.ts`）

`src/core/assetCatalogConfig.ts` 定义了全局视觉预设 `DEFAULT_STUDIO_VISUAL_CONFIG`：

- `styleProfile`: `'q_soft' | 'architectural'`（默认 `'q_soft'`，软润圆角 Q 版白模取向）
- **5 层低饱和度建筑色彩与品类材质分层（`src/core/materials.ts` + `src/core/sceneCompiler.ts`）**：
  1. **建筑地面（`floor` / `floorWet`）**：暗夜深岩灰（`#3e434d`）与湿区冷板岩（`#303844`），压住底色衬托暖光与软装；
  2. **纤薄烟熏水晶玻璃墙（`wall`）**：外墙 `92mm` / 内墙 `60mm`，清冷烟熏冰灰（`opacity: 0.32`）配合 `PMREM` 棚拍反射；
  3. **柜体品类（`cabinet` / `cabinetAccent`）**：烟熏灰蓝高透亚克力（`opacity: 0.28 / 0.36`），衣柜/玄关柜/橱柜不挡视野且不与软装撞色；
  4. **软装家居品类（`furnitureSoft` / `furniture` / `woodLight` / `furnitureAccent` / `plant`）**：奶油燕麦白 + 暖米石 + 浅橡木原木 + 莫兰迪灰驼地毯 + 鼠尾草绿植（微透玉石感 `0.88~0.92`）；
  5. **智能设备品类（`device` / `deviceAccent` / `mep`）**：`100%` 实心冷铂银 + 深空钛灰饰件 + 冰青科技微光，形成「冷科技 vs 暖生活」对比。
- `glbOverrides`: `Record<string, GlbAssetMapping>`，集中登记待热替换的 Q 版 `.glb` 模型。

### 4.2 归一化适配器与生效路径（`src/core/glbAdapter.ts` + `src/core/sceneCompiler.ts`）

1. **放置资产文件**：将挑选或精修好的 Q 版 `.glb` 文件放到 `public/models/` 目录（例如 `public/models/q_sofa_curved.glb`）。
2. **登记映射项**：
   - 当前 `src/core/sceneCompiler.ts` 的 `buildThreeFloorPlan()` 会在构建每个家具节点时检查 `GLB_ASSET_OVERRIDES[resolved.asset.id]`（位于 `src/core/glbAdapter.ts`）。
   - 请将映射配置写入 `GLB_ASSET_OVERRIDES`（若后续由 `assetCatalogConfig.ts` 统一接管，可在 `glbAdapter.ts` 中合并 `DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides`）：

```ts
// src/core/glbAdapter.ts (或 src/core/assetCatalogConfig.ts 中同步维护)
export const GLB_ASSET_OVERRIDES: Record<string, GlbAssetMapping> = {
  sofa_curved: {
    url: '/models/q_sofa_curved.glb',
    sourceForwardRotationDeg: 0, // 若源模型正面朝 -Z 或 +X，用 90 / 180 / -90 修正至 +Z
    preserveAspect: true,        // true = 等比缩放入框；false = 严格贴合国标宽深高包围盒
    materialRole: 'furnitureSoft',
    edgeThresholdDeg: 28,
  },
  bed_double: {
    url: '/models/q_bed_double.glb',
    materialRole: 'furnitureSoft',
  },
};
```

3. **`loadNormalizedGlbAsset()` 自动完成的 5 步归一化**：
   - 加载并按 `url` 缓存源 `.glb`（避免同款多件重复下载）；
   - 按 `sourceForwardRotationDeg` 将模型正面校准至本地 `+Z`（朝向室内）；
   - 遍历内部 `Mesh`，统一覆写为 `WhiteModelMaterials` 对应语义材质槽（保持白模/奶白氛围统一），开启阴影并叠加建筑折边细线；
   - 按 `targetSize`（单位 mm）计算缩放比，严格缩放到户型规划尺寸；
   - 根据资产定义的 `pivotY`（`bottom`/`center`/`top`）与 `pivotZ`（`back`/`center`）重算原点偏移，保证贴墙、落地、叠放与现有锚点求解 100% 兼容。加载失败时自动静默回退至程序化白模，不会阻塞页面。

---

## 5. 客户独立分享页、Home Assistant 桥接与高性能架构（已定案实现）

### 5.1 客户登录 -> 生成独立 3D 分享网页（安全无感链路）

为了做到「客户登录 Eevee 后即可获得一个独立分享链接展示 3D，同时绝不在浏览器暴露 Home Assistant Long-Lived Token」，推荐链路如下：

```mermaid
sequenceDiagram
    participant C as 客户浏览器（独立分享页）
    participant E as Eevee 后端服务（鉴权 & 网关代理）
    participant HA as Home Assistant (/api/websocket)

    Note over E: 1. 客户登录 Eevee 后，后端签发短期/可吊销 Share Token<br/>绑定 planId + perm(control|view) + 设备绑定表
    C->>E: 2. 打开 https://3d.eevee.app/?share=<token>&perm=control
    E-->>C: 3. 返回户型 FloorPlanSpec JSON + 初始绑定与设备快照
    C->>E: 4. 建立 WebSocket (?token=<shareToken>)
    E->>HA: 5. 服务端使用受保护的 HA Token 订阅 state_changed
    HA-->>E: 6. HA 实时状态变更
    E-->>C: 7. 经 homeAssistantAdapter 转译为 eevee:state_patch / telemetry_override
    C->>E: 8. 客户点击开灯 -> 0ms 触发 3D 动效 + 发送 twin:device_intent(req_1)
    E->>HA: 9. 校验 perm === 'control' -> call_service(light.turn_on)
    HA-->>E: 10. 返回 result.success
    E-->>C: 11. 回推 eevee:command_ack(req_1, ok: true/false)，失败则自动回滚
```

- **前端已内置独立分享页模式**：访问 URL 带 `?share=<token>` 即自动进入纯净客户展示视图，隐藏所有工程菜单（JSON / 国标 / 资产展厅 / Demo 切换），支持以下参数：
  - `perm=control`（可实时控设备）或 `perm=view`（只读查看，防止误触）
  - `plan=<planId>`、`theme=night|mist|sunny|sunset`、`perf=auto|high|balanced|lite`、`title=<自定义客户标题>`、`ws=<wss://...>`
- 点击顶部栏 **「分享」** 即可可视化配置并一键复制独立分享链接或新窗口预览。

### 5.2 Eevee 底层 Home Assistant 双向适配器（`src/eevee/homeAssistantAdapter.ts`）

内置纯 TypeScript 双向转译器与 `HomeAssistantWebSocketTransport`（既可直接放在 Eevee Node 后端做网关代理，也可在局域网直连 HA）：

| HA Domain | 入站状态转译（HA -> 3D） | 出站服务调用（3D -> HA） |
| :--- | :--- | :--- |
| `light.*` | `brightness(0..255)` -> `0..100%`，`color_temp_kelvin` / `mireds` -> `kelvin`（支持 `baseboard_strip`） | `light.turn_on` (`brightness_pct`, `kelvin`) / `light.turn_off` |
| `cover.*` | `current_position` (`0..100`) 或 `open`/`closed` | `cover.set_cover_position` (`position`) |
| `climate.*` | `cool`/`heat`/`fan_only`/`off` + `temperature` + 自动同步 `current_temperature`/`current_humidity` 到房顶温度胶囊 | `climate.set_hvac_mode` + `climate.set_temperature` / `climate.turn_off` |
| `media_player.*` | `on` / `off` | `media_player.turn_on` / `media_player.turn_off` |
| `lock.*` | `locked` / `unlocked` | `lock.lock` / `lock.unlock` |
| `alarm_control_panel.*` | `armed_away` / `armed_home` / `disarmed` | `alarm_control_panel.alarm_arm_away` / `alarm_arm_home` / `alarm_disarm` |
| `camera.*` | `streaming`/`recording`/`idle` vs `off` | `camera.turn_on` / `camera.turn_off` |
| `binary_sensor.*` | 按 `device_class` 自动归类门窗磁 / 人体存在 / 烟雾水浸告警 | 只读状态推送 |
| `sensor.*` | 温湿度 / PM2.5 / 全屋实时功率（自动处理 `kW` -> `W`）与今日累计电量 | 只读遥测推送 |

### 5.3 高性能渲染与首屏加载优化清单

为确保客户在桌面浏览器及微信/手机端打开独立分享链接也能秒开且 60fps 流畅：

1. **分包与按需懒加载（`vite.config.ts` + `App.tsx`）**：
   - 将 `three`、`react`、`zod`、`lucide-react` 独立拆分 vendor chunk，利用浏览器长期缓存；
   - `CatalogWorkspace`（54 件标准资产展厅）通过 `React.lazy()` 懒加载，客户独立分享页 **完全不下载展厅代码**。
2. **零每帧 DOM 重建（`FloorPlanViewport.tsx`）**：
   - 房顶温度胶囊与标高引线改用 **持久化 DOM 对象池 + `translate3d` GPU 合成 + 脏指纹比对**，仅在像素坐标或温度状态真正变化时局部更新，彻底消除 60fps `innerHTML` 重排与点击丢失。
3. **自适应画质档位与后台休眠（`?perf=auto|high|balanced|lite`）**：
   - 移动端/低核心设备自动切换 `lite`（DPR 上限 `1.25`、阴影 `1024×1024`、静置 `24fps`）；桌面默认 `balanced`（DPR `1.75`、静置 `36fps`）；交互旋转、镜头聚焦、设备开关与告警时立即唤醒满帧 `60fps`；
   - `document.hidden` 监听在标签页切入后台时自动暂停 WebGL `requestAnimationFrame`，零后台耗电；
   - 全场景仅 1 盏主方向光开启阴影贴图，所有房间点光源关闭 `castShadow`，大幅降低 Draw Call 与片元着色开销。
4. **平面图 AI 识图落库流水线**：
   - Eevee 后端把 `engine.exportAiManifest()`（约 1500 tokens 极简字典）注入识图大模型 Prompt -> 输出 `FloorPlanSpec JSON` -> 后端运行 `parseFloorPlanJson()` + `compileFloorPlan()` 校验穿模与门扇冲突 -> 若 `issues.length > 0` 自动带错误反馈给大模型自我修复 1~2 轮 -> 落库并与 HA 实体绑定后通过分享链接直接分发。
