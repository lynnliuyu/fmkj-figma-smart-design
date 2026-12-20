# 繁梦空间 / Eevee 系统权威手册（Stage 1 基线 · #790）

> 本手册遵循老板 2026-12-21 01:47 拍板的最高质量红线：
> **这是真实生产系统，不是 Demo。严禁任何假数据、假方案、假报价、硬编码 Mock 清单或只改前端 `useState` 不写库的假交互。**
> 后续 `#791`（微信小程序同步）/ `#792`（全站章节收口）请在此文档基础上继续增量扩写。

---

## 一、核心原则与网页端解禁策略（Issue #790）

1. **主入口转向「网页端 + 微信小程序」**：
   - `src/lib/workspace-access.ts` 中 `canAccessWorkspace()` 默认放行普通电脑与手机浏览器直进完整业主工作台（`/express`、`/projects`、`/quotes`、`/proposal`、`/membership`、`/install-orders`）；
   - 桌面客户端（`/download`）退居页脚与首页顶栏次级入口 `#desktop`（保留 Electron `FanmengSpaceDesktop` 完整可用）；
   - 仅当运维显式设置 `EEVEE_ALLOW_WEB_WORKSPACE === '0'` 时应急回退为仅桌面端拦截模式。
2. **L3 安全防线零降级**：
   - 所有受保护页面未登录访问严格跳转 `/login`；
   - 所有受保护写接口未登录严格返回 `401`、跨用户越权严格返回 `403`/`404`、写操作强制调用 `rejectCrossOrigin(request)` 同源 CSRF 校验；
   - 公开页与成员侧严禁下发 `cost`、原始联盟链接（`jdUrl`/`tbUrl`）、淘口令原文（`tbTpwd`）或业主/服务商私密联系方式。

---

## 二、业主 5 步一站式规划台：真实数据全链路连通

### 1. 共享纯函数规则引擎

- **路径**：`src/lib/owner-planner.ts`（零 React / DOM / Node / Payload 依赖，供网页端与 Stage 2 小程序 100% 同口径共用）
- **职责**：
  - `buildModularPlanPoints(rooms, modules, width, height)`：根据 `无主灯 ↔ 有主灯`、安防监控、全屋 Wi-Fi、电动窗帘、智能门锁、传感安防与生态平台，使用 `src/lib/device-types.ts` 规范键（如 `spotlight`、`downlight`、`track-light`、`ceiling-light`、`ap-node`、`ac-router`、`curtain-track`、`motion-sensor` 等）确定性生成 2D 点位；
  - `computeModularQuote(points, catalog, defaults, modules)`：**仅匹配真实在售 `Products` 记录**；未匹配到正价商品的设备如实标记 `pricePending: true`（「待选型」），**绝不编造假型号或假价格**；
  - `buildQuoteCsv()`（含 UTF-8 BOM 与公式注入防护 `= + - @ \t \r` 前置 `'`）与 `buildPlanSvg()`（房间名固定左上角白描边避免中心点位重叠）。

### 2. 真实数据表与读写接口

| 层级           | 真实表 / 接口                                                                                        | 读写职责与权限                                                                                                                                                                                                                                                                                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 产品库         | `products`（经 `getCatalog()` 读取，按 `status === 'active'` 全量投影）                              | 仅下发白名单字段与 `hasJdLink` / `hasTaobaoUrl` / `hasTaobaoTpwd` 布尔标记，零原链接/口令/成本泄露                                                                                                                                                                                                                                                                               |
| 项目与点位     | `projects`（`pointMap`、`defaultProducts`、`platform`、`needSummary`）                               | `pointMap.elements` 存真实房间区域与规范 `type: 'image'` 点位（复用 `buildPointElements` 与 `isPointElement`，兼容 `customData.kind` 为空的历史/AI 点位）；`pointMap.appState.ownerPlannerModules` 存模块化选项（已在 `compactScene()` 与点位图保存接口中保留）；`defaultProducts` 存用户行内更换商品的真实 `productId` 绑定；`needSummary` 仅在为空或以「规划配置：」开头时更新 |
| 报价单         | `quotes`（`items`、`productTotal`、`feeTotal`、`total`、`status`、`notes`）                          | 总额始终由 `Quotes` 集合 `beforeChange` 钩子在服务端重算；仅允许同步 `status === 'draft'` 的草稿报价，非草稿或已签合同报价直接拒绝并原子回滚；合并草稿时完整保留无 `product` 的手工报价行、非托管设备行与已有 `notes`                                                                                                                                                            |
| 规划持久化 API | `GET / PATCH /api/express/planner/[projectId]`（`src/app/api/express/planner/[projectId]/route.ts`） | 强制登录（`401`）+ `rejectCrossOrigin` CSRF（`403`）+ `withProjectLock` 事务并发锁 + `overrideAccess: false, user` 行级归属校验；`PATCH` 校验 `isDeviceType()` 白名单；主图纸含手工/AI 点位且未传 `confirmOverwrite: true` 时返回 `409`（`CONFIRM_OVERWRITE_POINTS`）并由前端二次确认；任何写入失败均在事务内抛错，原子回滚 `projects` 与 `quotes`                               |
| 装调撮合闭环   | `install-orders` / `service-partners` / `install-bids`（`#787`）                                     | `/projects/[id]/install-order` 读取同一份 `projects` 真实面积/点位/品类；自定义业主接口位于 `/api/my/install-orders/**`（不遮蔽 Payload 原生 `/api/install-orders`）                                                                                                                                                                                                             |

### 3. 五端同源一致路径

当业主在 `/express/[projectId]` 切换 `无主灯 ↔ 有主灯`、开关功能模块或「更换商品」时：

1. 调用 `PATCH /api/express/planner/[projectId]` 写回 Postgres `projects`（`pointMap` + `defaultProducts` + `platform` + `needSummary`）与 `quotes`；
2. **F5 刷新 `/express/[projectId]`** → 从 Postgres 重读完全相同的模块、点位、选型商品与总价；
3. **导出 CSV / 2D SVG / 打印** → 直接基于同一份真值导出；
4. **打开 `/projects/[id]/quotes` 与 `/projects/[id]/proposal`** → 读取同一条 `quotes` 与 `projects.pointMap`；
5. **微信小程序 `/mp/v1/projects/[id]` & `/mp/v1/projects/[id]/quotes`** → 读取同一套数据库记录；
6. **一键匹配安装调试服务商 `/projects/[id]/install-order`** → 自动携带同一项目的真实面积、点位与品类。

---

## 三、微信小程序全面 B2C 业主 5 步闭环（Stage 2 · #791）

1. **去 B 端化与统一账号互通**：
   - 取消旧「我是业主 / 我是集成商」二选一拦路页（`miniprogram/pages/identity` 与 `pages/home` 均平滑重定向至业主规划首页 `pages/plans/index`）；
   - 保留微信一键登录（`/mp/v1/auth/wechat`）与扫码登录电脑网页版（`/mp/v1/auth/qr-confirm`），网页与小程序账号及方案 100% 互通。
2. **新增真库 `/mp/v1/` 接口（复用 Stage 1 与 `#787`，零假数据）**：
   - `GET / PUT /mp/v1/planner/[projectId]`：响应封装为 `{ ok: true, data: { state, catalog } }`（区别于网页端 `/api/express/planner/[projectId]` 的扁平 `{ ok: true, state, catalog }`）；直接复用 `owner-planner-server.ts`（`wx.request` 使用 `PUT` 代替 `PATCH`），完整支持模块化切换、真库换品、规范 `type: 'image'` 点位、`customData.productId` 同步、`409 QUOTE_LOCKED` / `CONFIRM_OVERWRITE_POINTS` 与原子事务回滚；新项目尚无 `appState.ownerPlannerModules` 且主图纸点位为 `0` 时，首次提交全默认模块也会真实写入 `type: 'image'` 点位与草稿 `quotes` 行；
   - 配套复用既有接口：`GET /mp/v1/projects/[id]/point-map?scope=all`（底图只读预览）、`POST /mp/v1/projects/[id]/share`（幂等开启脱敏分享链接）、`GET /mp/v1/products/[id]/tb-tpwd`（按需获取淘宝口令）；
   - `GET / POST /mp/v1/install-orders`（支持 `?draftProjectId=` 脱敏概况）与 `GET / PUT /mp/v1/install-orders/[id]`：直接复用 `#787` `install-marketplace-server.ts`，不遮蔽 Payload 原生 `/api/install-orders`，零 `platformFeeYuan` / 未撮合前联系方式泄露。
3. **业主 5 步页面链路**：
   - ① `pages/plans`：拍照/相册上传户型图 + 模块化配置 → `POST /mp/v1/projects` + `upload /sheets?mode=all` + `PUT /mp/v1/planner/[projectId]`；
   - ②③④ `pages/planner`：`movable-area` 可缩放 2D 点位图、实时切换模块落库、底部抽屉从真实 `Products` 更换商品（含淘宝口令一键复制与 3D 温和提示）、导出摘要/脱敏分享链接/微信转发、`¥20` 专家审核（微信号 `智能玩家-L宇`）；
   - ⑤ `pages/install-order` & `pages/install-orders`：直通 `InstallOrders` 发布安装调试需求，并在「我的 → 我的安装单」查看状态与脱敏服务商意向或关闭需求。

---

## 四、严禁红线（给后续 Agent 的约束）

- 严禁在 `src/lib/owner-planner.ts` 或任何页面内重新引入 `FALLBACK_CATALOG_BY_TYPE`、`REF-*` 或任何硬编码假单价/假商品；
- 严禁在登录态项目页只改前端 `useState` 而不调用服务端写库接口；
- 严禁将游客示例布局与用户上传的真实户型图片拼贴成假识别结果；
- 涉及 `twin-3d/**`、`desktop/**`、`.github/**`、`next.config.ts` 与老用户积分余额时须单独提提案批准。
