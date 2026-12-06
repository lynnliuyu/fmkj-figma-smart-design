# 架构变更提案：Phase 1 — 3D 智控空间预览 & 客户分享融合（`twin-3d` 插件）

> **适用目标仓库**：Eevee / 繁梦空间（DreamStars，`src/plugins/index.ts`、`src/collections/Projects.ts`、`/projects/[id]/twin-3d`、`/share/[token]`、`/showcase`）
> **对应 3D 渲染引擎仓库**：`3d-windows`（已在本仓就绪 `pointMapCompiler.ts`、`protocol.ts`、`?embed=design|share`）
> **状态**：待架构审批（遵循 Eevee `PROJECT-ARCHITECTURE.md §0.1` 模板）

---

## 1. 背景与核心边界约定

在 Eevee 现有核心工作流（户型分析 → 2D 点位图 → 报价生成 → 横版方案 PDF → 客户分享）基础上，接入本 3D 智控空间引擎作为**可选增量插件（`twin-3d`）**，优先落地方案演示与客户成交体验（Phase 1 不耦合 Home Assistant 真实控房，HA 实时孪生留待 Phase 2）。

### 黄金数据边界（Single Source of Truth）

| 数据层 | 唯一真源（SSOT） | 是否绑定真实商品 SKU | 说明 |
| --- | --- | --- | --- |
| **墙体 / 门窗 / 白模软装家具** | `Projects.twin3d`（可选 JSON） | **否（永不匹配真实商品）** | 纯 3D 空间壳与氛围配景，仅用于呈现户型空间感、2D⇄3D 生长动画与灯光/窗帘/地暖效果 |
| **智能设备点位 & 选品报价** | `Projects.pointMap` + 报价项 | **是（唯一真源）** | 3D 引擎通过 `compileEeveeProjectToFloorPlan()` 实时读取 `Sheet + Areas + Points`，将 `pointId / code / deviceType / productId / productName / brandName / unitPrice` 投影为 3D 点位与交互档案 |

---

## 2. 架构变更摘要（Eevee §0.1 标准格式）

### 修改前

1. `Projects` Collection 仅保存 `pointMap`（2D Excalidraw/Smart-Home 画布）、报价单与方案文本，无 3D 空间壳字段。
2. 设计师只能在 2D 点位图上给客户讲解灯光、窗帘、空调与地暖布局；客户分享页 `/share/[token]` 与案例展示页 `/showcase` 仅支持 2D 平面/图文预览。
3. `src/plugins/index.ts` 中已登记 11 个插件，尚无 `twin-3d` 插件注册项。

### 修改后

1. **新增可选插件 `twin-3d`**：在 `src/plugins/index.ts`（`RAW_PLUGINS`）注册 `id: 'twin-3d'`，核心 2D 点位图与报价流程**零反向依赖**该插件（关闭插件时系统行为与修改前完全一致）。
2. **`Projects` 新增可选只读容错字段 `twin3d`（JSON，默认 `null`）**：
   - 仅存储纯白模空间壳 `EeveeTwin3dShell`：`backdrop2d`、`walls`、`openings`、`rooms?`、`furniture?`、`zones?`、`lightingDesignMode?`、`acDesignMode?`、`standards?`、`itemColorOverrides?`、`entityBindings?`。
   - **不存储**任何商品 SKU、点位价格或重复的点位坐标（点位永远实时从 `pointMap` 编译投影）。
3. **新增只读数据聚合接口 `GET /api/projects/[id]/twin-3d/data`**（以及分享态免登校验路由 `GET /api/share/[token]/twin-3d/data`）：
   - 服务端解码 `project.pointMap`（复用 `src/board/packs/smart-home/codec.ts`）并关联 `Products` 表只读投影 `{ productName, brandName, unitPrice }`，输出标准 `EeveeProjectTwinPayload`。
   - 返回的底图 `sheet.imageUrl` 走同源 `/api/media/...` 或带 CORS 的签名 URL（3D 端已配置 `crossOrigin='anonymous'`，确保 2K 截图不触发 Canvas 污染）。
4. **新增项目内 3D 预览页 `/projects/[id]/twin-3d`**：
   - 以 `<iframe src="${TWIN_3D_ORIGIN}/?embed=design&origin=${window.origin}" />` 加载 3D 引擎。
   - 监听 `twin:ready` 后立即 `postMessage` 发送 `eevee:init_from_project`；支持侧边点位清单联动（`eevee:highlight_points` ⇄ `twin:point_selected`）、一键 `2D ⇄ 3D` 演示（`eevee:set_view_mode`）及一键抓取 2K 渲染图（`eevee:request_snapshot` → `twin:snapshot_ready` → 上传至 Eevee `Media` 并插入横版方案 PDF）。
5. **客户分享页 `/share/[token]` 与案例页 `/showcase` 增量 Tab**：
   - 当 `project.twin3d` 存在时展示「3D 空间漫游」Tab，使用 `?embed=share&title=...`（隐藏工程调试菜单、示范户型切换与软装改色工具，仅保留 2D⇄3D、日照/天气、场景与点位查看）。
   - 未生成 `twin3d` 的历史项目自动隐藏 3D Tab，零视觉干扰。

### 影响范围

- **Eevee 新增文件（建议）**：
  - `src/plugins/twin-3d/index.ts`（插件定义与能力声明）
  - `src/lib/twin3d-payload.ts`（将 `Projects.pointMap` + `Projects.twin3d` 组装为 `EeveeProjectTwinPayload`）
  - `src/app/api/projects/[id]/twin-3d/data/route.ts`
  - `src/app/api/share/[token]/twin-3d/data/route.ts`
  - `src/app/(frontend)/(workspace)/projects/[id]/twin-3d/page.tsx`
  - `src/components/twin-3d/Twin3dIframeHost.tsx`（通用 `PostMessage` 宿主桥组件，供设计态、分享态、案例页复用）
- **Eevee 最小改动文件**：
  - `src/plugins/index.ts`：向 `RAW_PLUGINS` 追加 `twin-3d` 插件元数据。
  - `src/collections/Projects.ts`：追加可选 `json` 字段 `twin3d`（nullable）。
  - `src/app/(frontend)/share/[token]/page.tsx` 与 `src/app/(frontend)/showcase/page.tsx`：当 `twin3d` 存在时条件渲染「3D 漫游」Tab。
  - 环境变量：`NEXT_PUBLIC_TWIN_3D_URL`（如本地开发 `http://localhost:5173`，线上独立静态部署地址或同域子路径 `/twin-3d/`）。

### 数据迁移 / 兼容

- **Schema 变更**：仅对 `projects` 表新增可空 JSONB 列 `twin3d`（`ALTER TABLE projects ADD COLUMN twin3d jsonb NULL;` 或 Payload migration 生成）。
- **向后兼容**：
  - 全部历史项目 `twin3d = null`，现有 2D 点位图、报价生成、PDF 导出、桌面端 HA 配对不受任何影响。
  - 3D 桥协议严格保持 `protocol: '1.0'` 向后兼容，旧消息 `eevee:init_plan` / `eevee:state_patch` / `eevee:command_ack` 全部保留。
- **权限与安全**：
  - `PostMessage` 严格校验 `event.origin === new URL(TWIN_3D_URL).origin`，不接受通配符来源写入；分享态接口仅通过 `shareToken` 暴露只读投影（不泄露内部成本价、客户手机号等敏感字段）。

### 回滚方式

1. **配置级秒级回滚**：清空 `NEXT_PUBLIC_TWIN_3D_URL` 或在 `RAW_PLUGINS` 禁用 `twin-3d`，所有 3D 入口自动隐藏。
2. **代码级回滚**：`git revert` Phase 1 PR；由于 `projects.twin3d` 为纯可选冗余列，无需破坏性降级迁移，可直接保留列或在确认无数据后 `DROP COLUMN`。

### 需要谁批准

- **项目架构负责人 / 产品负责人**（批准 `Projects.twin3d` 字段新增、`twin-3d` 插件注册及 `/share/[token]` 展示位）。

---

## 3. 前后端通信契约（3D 端已实现并测试）

### 3.1 iframe 嵌入地址约定

| 场景 | URL 参数 | 3D 端行为 |
| --- | --- | --- |
| 项目设计预览 (`/projects/[id]/twin-3d`) | `/?embed=design&origin=<hostOrigin>` | 自动启用 `PostMessageTransport`，隐藏「分享 / 示范户型 / 资产展厅」，保留 `2D⇄3D`、工程剖切、灯控、出图与点位档案 |
| 客户分享页 (`/share/[token]` / `/showcase`) | `/?embed=share&origin=<hostOrigin>&title=<项目名>` | 极简交付态：隐藏「分享 / 更多工程菜单 / 单件改色」，保留 `2D⇄3D`、日照天气、场景漫游与点位产品查看 |
| 只读分享态 | 追加 `&share=1&perm=view` | 禁用设备交互指令分发，仅允许视角旋转与查看 |

### 3.2 PostMessage 时序与载荷（`protocol: '1.0'`）

```mermaid
sequenceDiagram
  participant Host as Eevee Host (Next.js)
  participant Twin as 3D Twin iframe (embed=design|share)

  Twin->>Host: twin:ready { protocol: "1.0", planId, slots }
  Host->>Twin: eevee:init_from_project { project: EeveeProjectTwinPayload, embedMode, initialViewMode: "3d", autoPlayMorph: true }
  Twin->>Host: twin:ready { protocol: "1.0", planId: projectId, slots }

  Note over Host,Twin: 双向点位联动（2D 点位清单 / 报价单 ⇄ 3D 视口）
  Host->>Twin: eevee:highlight_points { pointIds: ["pt_12"], focus: true }
  Twin->>Host: twin:point_selected { pointId: "pt_12", pointCode: "L12", deviceType: "downlight", productId, productName, itemId, roomId }

  Note over Host,Twin: 2D ⇄ 3D 生长动画切换
  Host->>Twin: eevee:set_view_mode { viewMode: "2d" | "3d", animate: true, durationSec: 2.2 }
  Twin->>Host: twin:view_mode_changed { viewMode: "2d" | "3d" }

  Note over Host,Twin: 一键抓取 2K 渲染图插入横版方案 PDF
  Host->>Twin: eevee:request_snapshot { requestId: "snap_01", maxWidth: 2048 }
  Twin->>Host: twin:snapshot_ready { requestId: "snap_01", ok: true, dataUrl: "data:image/png;base64,...", width, height }
```

### 3.3 `EeveeProjectTwinPayload` 数据结构（与 `src/eevee/pointMapCompiler.ts` 严格一致）

```ts
export interface EeveeProjectTwinPayload {
  projectId: string;
  projectName: string;
  community?: string;
  platform?: string; // 'aqara' | 'mijia' | 'ha' | ...
  /** 来自 Projects.pointMap 的底图 Sheet（用于 2D⇄3D 贴图映射与坐标换算） */
  sheet?: {
    id: string;
    name: string;
    imageUrl?: string | null;
    width: number;
    height: number;
    x?: number;
    y?: number;
    mmPerUnit?: number | null;
    sourceWidth?: number;
    sourceHeight?: number;
    contentBox?: { x: number; y: number; width: number; height: number };
  } | null;
  /** 来自 Projects.pointMap 的房间分区 Area */
  areas?: Array<{
    id: string;
    name: string;
    areaType: string; // 'living' | 'master-bedroom' | 'kitchen' | 'bathroom' | ...
    x: number;
    y: number;
    width: number;
    height: number;
    poly?: [number, number][];
  }>;
  /** 来自 Projects.pointMap 的真实设备点位（唯一真实商品真源） */
  points?: Array<{
    id: string;
    code: string;
    deviceType: string; // Eevee src/lib/device-types.ts 固定设备类型
    productId?: string | null;
    productName?: string | null;
    brandName?: string | null;
    unitPrice?: number | null;
    areaId?: string | null;
    cx?: number;
    cy?: number;
    rx?: number | null;
    ry?: number | null;
    angle?: number;
  }>;
  /** 来自 Projects.twin3d 的纯空间白模壳（墙体/门窗/家具不匹配任何真实商品） */
  shell: {
    backdrop2d?: {
      imageUrl: string;
      sourceWidth: number;
      sourceHeight: number;
      cropPx?: { left: number; top: number; right: number; bottom: number };
      wallBoundsPx?: { west: number; east: number; north: number; south: number };
      wallBoundsMm?: { minX: number; maxX: number; minY: number; maxY: number };
    };
    walls: WallSpec[];
    openings: OpeningSpec[];
    rooms?: RoomSpec[];
    furniture?: ItemSpec[];
    zones?: ZonePresetInvocation[];
    lightingDesignMode?: 'main_light' | 'no_main_light';
    acDesignMode?: 'central' | 'wall_split';
    standards?: StandardsOverride;
    itemColorOverrides?: Record<string, string>;
    entityBindings?: Record<string, string>;
  };
}
```

---

## 4. Phase 2 演进预留（不在本期实施）

- **AI 一键生成 `Projects.twin3d` 白模壳**：接入 Eevee 现有户型图识别链路，输出本引擎精简 `AI Manifest` JSON 自动填充 `walls / openings / furniture`，设计师免手绘 3D。
- **桌面端 Electron + Home Assistant 实时控房（`?embed=live`）**：复用 Eevee `desktop/src/ha/client.js` 与 `src/lib/desktop-ha.ts` 的 `desktopHa:state` / `callService` 通道，映射 `Projects.twin3d.entityBindings` → `eevee:state_patch` & `eevee:command_ack`（3D 端已内置乐观动效 + 5s 超时回滚状态机与 `homeAssistantAdapter.ts`）。
