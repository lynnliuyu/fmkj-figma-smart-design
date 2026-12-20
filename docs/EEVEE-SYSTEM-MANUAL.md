# 繁梦空间 / Eevee 系统权威手册（B2C 全链路收官基线 · #792）

> 本手册遵循老板 2026-12-21 01:47 拍板的最高质量红线：
> **这是真实生产系统，不是 Demo。严禁任何假数据、假方案、假报价、硬编码 Mock 清单（如 `REF-*` / `FALLBACK_CATALOG`）或只改前端 `useState` 不落库的假交互。**
> 所有结论均逐条锚定本仓库真实存在的源码路径与符号名。

---

## 一、产品定位、网页端解禁与安全防线

1. **主入口转向「网页端 + 微信小程序」双端互通（#790 / #791）**：
   - `src/lib/workspace-access.ts` 中的 `canAccessWorkspace()` 默认放行普通电脑与手机浏览器直进完整业主工作台；桌面客户端（`/download`）保留为页脚与首页顶栏次级入口 `#desktop`；
   - 仅当运维显式设置 `EEVEE_ALLOW_WEB_WORKSPACE === '0'` 时应急回退为仅桌面端拦截模式；
   - 微信小程序已取消「业主 / 集成商」二选一拦路页，`miniprogram/pages/identity/index.js` 与 `miniprogram/pages/home/index.js` 均平滑重定向至业主 5 步规划首页 `miniprogram/pages/plans/index.js`；保留微信一键登录（`/mp/v1/auth/wechat`）与扫码登录网页端（`/mp/v1/auth/qr-confirm`）。
2. **L3 安全与隐私默认拒绝边界**：
   - 受保护页面未登录跳转 `/login`；受保护写接口未登录返回 `401`、跨用户越权返回 `403` / `404`；网页端写接口强制调用 `rejectCrossOrigin()` 同源 CSRF 校验；
   - 公开页与成员/业主侧严禁下发 `cost`、`costPrice`、原始联盟链接（`jdUrl` / `tbUrl`）、淘口令原文（`tbTpwd`）、`platformFeeYuan` 或未撮合前的服务商/业主真实联系方式与精确门牌号。

---

## 二、真实数据来源、计算依据与商业闭环锚点

| 能力模块              | 真实数据源与服务端锚点                                                                                                                                                                                                                                                                                                                                                                                                                          | 计算依据与防呆规则                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 产品库与选型          | `products` 集合 → `getCatalog()` → `src/lib/owner-planner-server.ts` (`projectCatalogToPlannerItems`)                                                                                                                                                                                                                                                                                                                                           | 仅投影 `status === 'active'` 且有规范 `deviceType` 与数值价格的在售商品；未匹配到正价商品时如实标记 `pricePending: true`（「待选型」），不计入已定价总额，绝不编造假型号或假价格                                                                                                                                                                                                                                                                                                                                              |
| 规划纯函数引擎        | `src/lib/owner-planner.ts` (`DEFAULT_PLANNER_MODULES`, `validatePlannerModulesInput`, `buildModularPlanPoints`, `computeModularQuote`, `buildQuoteCsv`, `buildPlanSvg`)                                                                                                                                                                                                                                                                         | 零 React / DOM / Node / Payload 依赖，网页与小程序 100% 同口径；CSV 导出含 UTF-8 BOM 并对 `= + - @ \t \r` 开头文本前置单引号防公式注入；SVG 房间名统一绘制在左上角并加白描边防遮挡                                                                                                                                                                                                                                                                                                                                            |
| 2D 点位图单一事实源   | `src/lib/point-filter.ts` (`NON_POINT_KINDS`, `isNonPointKind`, `iterateValidPointElements`, `scopeSceneToSheet`) + `src/lib/point-scene.ts` (`isPointElement`, `buildPointElements`, `compactScene`, `normalizeScene`, `scenePoints`) + `src/lib/point-markers.ts` (`markerFileId`, `markerUrl`)                                                                                                                                               | 点位统一采用规范 `type: 'image'` + `fileId` 标记图标（零 `ellipse` 孤儿）；`isPointElement()` 复用 `isNonPointKind()` 排除 `sheet` / `sheet-title` / `area` / `area-label` / `label`，同时兼容 `customData.kind` 为空的历史/AI 点位（如 `湖山赋`）                                                                                                                                                                                                                                                                            |
| 报价单动态计价与锁单  | `src/collections/Quotes.ts` (`Quotes` `beforeChange` 钩子) + `src/lib/owner-planner-server.ts` (`mergePlannerQuoteItems`, `persistProjectPlannerUpdate`)                                                                                                                                                                                                                                                                                        | 总额始终由服务端 `beforeChange` 按明细重算；仅允许同步 `status === 'draft'` 的草稿报价（非草稿返回 `409 QUOTE_LOCKED`，已签合同抛出 `403` 并在 `withProjectLock` 事务内原子回滚 `projects` 与 `quotes`）；合并草稿时完整保留无 `product` 手工行、非规划托管设备行与已有 `notes`                                                                                                                                                                                                                                               |
| 3D 实景计费与首单免费 | `src/lib/twin3d-credits.ts` (`getTwin3dGenerateCost`)                                                                                                                                                                                                                                                                                                                                                                                           | 真实扣减用户 `aiCredits`（当前单次生成积分由 `getTwin3dGenerateCost()` 服务端读取配置）；前端与小程序温和提示「3D 实景：首单免费体验 1 次，第 2 次起 ¥9.9 / 次」                                                                                                                                                                                                                                                                                                                                                              |
| 专属顾问 1 对 1       | `miniprogram/utils/planner-options.js` (`ADVISOR_WECHAT`, `copyAdvisorWechat`) + `miniprogram/pages/advisor/index.js` + `miniprogram/pages/planner/index.wxml` + `src/components/expert-review-dialog.tsx` (`ExpertReviewEntry`) + `src/app/(frontend)/express/_components/owner-planner-dialogs.tsx` (`GuestExpertReviewDialog`)                                                                                                               | 温和引导「建议花 ¥20 请专属顾问 1 对 1 审方案、改报价」，提供一键复制顾问微信号 `智能玩家-L宇` 与微信原生 `open-type="share"` 转发方案                                                                                                                                                                                                                                                                                                                                                                                        |
| 京东 / 淘宝 CPS 推广  | `src/lib/product-tb.ts` (`handleMpProductTaobaoTpwd`) + `src/app/(frontend)/go/p/[id]/route.ts`、`src/app/(frontend)/go/p/[id]/tb/route.ts`、`src/app/(frontend)/go/p/[id]/tb-tpwd/route.ts`、`src/app/(frontend)/mp/v1/products/[id]/tb-tpwd/route.ts`                                                                                                                                                                                         | `CatalogProduct` 仅暴露布尔标记 `hasTaobao` / `hasJdLink` / `hasTaobaoUrl`（规划 DTO 投影为 `hasTaobaoTpwd`）；真实跳转链接与淘口令仅在用户主动点击时按需由服务端出站                                                                                                                                                                                                                                                                                                                                                         |
| 安装调试撮合与脱敏    | `src/lib/install-marketplace.ts` (`redactSensitiveFreeText`, `validateInstallOrderInput`, `projectPublicOrderSummary`, `projectOwnerOrder`) + `src/lib/install-marketplace-server.ts` (`buildMaskedOrderSnapshot`, `createInstallOrderForOwner`, `isDuplicateBidError`, `submitInstallBidForPartner`, `listOwnerInstallOrders`, `updateOwnerInstallOrder`) + `src/components/install-marketplace/masked-plan-preview.tsx` (`MaskedPlanPreview`) | `redactSensitiveFreeText()` 严格脱敏手机号、邮箱、`A栋` / `1804室` / `5栋3单元` / `1804室2厅` 等门牌及微信号，同时精准保留「`4室2厅`」「`3室1厅2卫`」等正常户型描述；`MaskedPlanPreview` 将房间标注放在最顶层 `<g data-layer="room-labels">` 左上角安全锚点，永不压中心点位并适配浅/深双主题；`submitInstallBidForPartner()` 经 `isDuplicateBidError()` 兼容捕获 PG `23505`、`cause.code === '23505'` 及 Payload `ValidationError(400)`（`order` / `partner`），统一返回语义化 `409`；业主自主心理出价必填（`50–500,000 元`） |

---

## 三、五端 100% 同源连通链路与接口差异

当业主在网页端或微信小程序切换 `无主灯 ↔ 有主灯`、开关功能模块、切换生态或「更换商品」时，均写入同一份 Postgres 真库记录（`projects.pointMap`、`projects.defaultProducts`、`projects.platform`、`projects.needSummary` 与 `quotes`）：

| 端 / 入口            | 路由 / 文件                                                                                                           | 请求方式与响应封装                                                          | 核心同步保障                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 网页 5 步规划台      | `src/app/api/express/planner/[projectId]/route.ts`                                                                    | `GET` / `PATCH` → 扁平 `{ ok: true, state, catalog }`                       | `rejectCrossOrigin()` CSRF + `withProjectLock` 事务锁 + `overrideAccess: false, user`        |
| 微信小程序规划台     | `src/app/(frontend)/mp/v1/planner/[projectId]/route.ts`                                                               | `GET` / `PUT`（微信不支持 PATCH）→ `{ ok: true, data: { state, catalog } }` | `mpRoute` 鉴权，直接复用 `loadProjectPlannerState` / `persistProjectPlannerUpdate`           |
| 小程序配套只读与分享 | `GET /mp/v1/projects/[id]/point-map?scope=all`、`POST /mp/v1/projects/[id]/share`、`GET /mp/v1/products/[id]/tb-tpwd` | `{ ok: true, data: ... }`                                                   | 底图只读预览、幂等开启脱敏分享链接、按需获取淘宝口令                                         |
| 小程序安装调试单     | `src/app/(frontend)/mp/v1/install-orders/route.ts`（支持 `?draftProjectId=`）与 `[id]/route.ts`                       | `GET` / `POST` / `PUT` → `{ ok: true, data: ... }`                          | 复用 `install-marketplace-server.ts`，不遮蔽 Payload 原生 `/api/install-orders`              |
| 点位图编辑器保存     | `src/app/(frontend)/(workspace)/projects/[id]/point-map/data/route.ts`                                                | `GET` / `PUT`                                                               | 保存时显式保留 `appState.ownerPlannerModules`；`compactScene()` 保留标记文件与规划模块元数据 |

### 关键并发与点位保护规则（`src/lib/owner-planner-server.ts`）

1. **首轮默认模块真实落库**：`hasPersistedPlannerModules()` 检测项目尚无 `appState.ownerPlannerModules` 且主图纸有效点位为 `0` 时，即使首次传入全默认 `DEFAULT_PLANNER_MODULES` 也强制写入规范 `type: 'image'` 点位并创建草稿 `quotes` 行，杜绝「内存有总价但数据库 0 点位 / 无报价」。
2. **已有 AI / 手工点位 + 全默认模块保留原点位**：若上传识图已导入点位（或历史项目已有 `kind: null` 点位），首次传入全默认模块且无布局差异时保留原点位并创建/同步草稿报价；若布局变更（如无主灯切有主灯）且未传 `confirmOverwrite: true`，统一返回 `409 CONFIRM_OVERWRITE_POINTS` 交由前端二次确认（`miniprogram/pages/plans/index.js`、`miniprogram/pages/planner/index.js` 与 `src/app/(frontend)/express/_components/express-planner-panel.tsx` 均无硬编码覆写）。
3. **`swap` 与仅切生态同步点位 `customData.productId`**：
   - `swap`（校验 `isDeviceType()` 白名单与在售 `Products` 记录）同步更新 `projects.defaultProducts`、`quotes` 及全部对应品类 `isPointElement(el)` 点位（含非主图纸）的 `customData.productId`，不触发 `409`；
   - 仅切换 `ecosystem` 时直接复用 `computeModularQuote()` 结果同步点位 `customData.productId`；若新生态某品类暂无在售商品（`null`），执行 `delete nextCustomData.productId` 清除旧生态残留 ID，确保 2D/3D/方案书/报价 100% 同源一致。
4. **`needSummary` 保护**：仅在为空或以「规划配置：」开头时由规划台更新，绝不覆写业主原始手写备注。

---

## 四、微信小程序页面矩阵（纯 B2C 业主 5 步）

- **① 开始规划**：`miniprogram/pages/plans/index.js` — 拍照/相册上传户型图 + 模块化配置 → `POST /mp/v1/projects` + `upload /sheets?mode=all` + `PUT /mp/v1/planner/[projectId]`（遇 `409` 弹窗确认，遇非 `409` 错误明确 toast 提示不空吞）。
- **②③④ 2D 点位、实时报价、换品与审单**：`miniprogram/pages/planner/index.js` — `movable-area` 可缩放 2D 点位图、图层筛选、模块切换胶囊、真实 `Products` 底部换品抽屉、淘宝口令复制、京东参考提示、`miniprogram/pages/planner/index.wxml` 第 95 行按 `state.quoteId` 诚实区分「数据库实时总价 / 待保存报价单」、导出摘要/脱敏分享链接/微信转发、¥20 专属顾问引导。
- **⑤ 安装调试发单与管理**：`miniprogram/pages/install-order/index.js`（必填自主心理出价 `50–500,000 元`）与 `miniprogram/pages/install-orders/index.js`（「我的 → 我的安装单」查看状态与脱敏服务商意向、支持关闭需求）。
- **统一底部导航（4 项）**：`规划`（`pages/plans/index`）· `我的方案`（`pages/projects/index`）· `顾问`（`pages/advisor/index`）· `我的`（`pages/mine/index`），由 `miniprogram/custom-tab-bar/index.js` 与 `miniprogram/utils/identity.js` 驱动。
- **静态体检护栏**：`src/lib/miniprogram-static.test.ts` 持续校验 `app.json` 完整性、JSON/JS/WXML 语法与闭合、路由跳转合法性以及零 B2B 拦路死语/假 SKU。

---

## 五、严禁红线（给后续 Agent 的约束）

- 严禁重新引入 `FALLBACK_CATALOG_BY_TYPE`、`REF-*` 或任何硬编码假单价/假商品；
- 严禁在登录态项目页只改前端 `useState` 而不调用服务端写库接口；
- 严禁将 `translucentMode: true` 等已废弃覆盖参数重新传回 `twin-3d` 宿主页同步消息；
- 严禁擅自发布 `fmkj.top`、擅自上传/提交微信小程序审核、或触碰 `twin-3d/**`、`desktop/**`、`.github/**`、`next.config.*`、数据库 migrations 及存量用户积分余额；
- 严禁读写、启动、停止或重启本机共享开发库（如 `:55432` / `:3456`）。
