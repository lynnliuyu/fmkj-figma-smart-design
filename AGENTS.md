# 繁梦空间 / DreamStars

本仓库使用 Next.js App Router、React 19、Payload（自托管 Postgres）、Tailwind CSS v4 和 Astryx。接手时先读 [README.md](./README.md)、[PROJECT-ARCHITECTURE.md](./PROJECT-ARCHITECTURE.md) 和 [本地开发手册](./docs/LOCAL-DEV.md)。历史交付与迁移记录见 [归档索引](./docs/archive/README.md)。

## 配置与交付环境

- `src/payload.config.ts` 转发到 `src/payload.selfhost.config.ts`，后者使用 `buildConfig()`、`postgresAdapter()` 和 `DATABASE_URI`。提交前走自托管验证流程。保留 `.figma/make/` 下现有生命周期文件和 `next.config.ts` 中 `FIGMA_PUBLIC_URL` 的预览代理配置。
- 在 Figma Make 托管环境中，数据库、Admin SSO、上传存储和平台环境变量由平台管理。旧托管模板使用 `buildFigmaConfig()`，不得自行替换平台适配器或启动流程。Make 开发服务由平台在 `$PORT` 启动。普通本地检出按 [本地开发手册](./docs/LOCAL-DEV.md) 启动。
- 不读取或提交 `.env`、生产密钥、客户数据或数据库导出。第三方密钥通过部署环境注入，Make 内用环境变量卡片。仅在服务端引用。`NEXT_PUBLIC_*` 与 `VITE_*` 只放有意公开的配置。

## 前端

- 页面放在 `src/app/(frontend)/`，`src/app/(payload)/` 由 Payload 管理。优先复用组件、Astryx token 与 JSX 内的 Tailwind 工具类。`styles.css` 用于共享 token 和全局基础样式。
- 涉及路由、页面、组件、缓存、图片、元数据时加载 `nextjs-docs`。固定页面保持静态。Server Component 中的交互用 CSS 或 Client Component 边界。若 Client Component 在 `useTransition` 内调用 Server Action，Action 返回可序列化结果，成功后由客户端 `router.refresh()`。
- CMS 动态路由先确定内容生命周期。构建期快照使用构建期读取，并说明 Admin 编辑后需再次发布。发布后需保持最新的页面，在写 UI 前实现缓存查询与集合 hooks。每次写入失效列表、原路由键和新路由键，媒体更新也失效受影响的页面。用一次独立的已发布修改验证新生产请求能看到内容。
- 使用 `next/image` 加载 Payload 图片时传 `media.url`，保留 `figma-image-loader.ts`。该 loader 为相对上传 URL 添加尺寸参数，其他 URL 原样传递。预览及发布验收检查替换上传后的图片有非零尺寸。
- 前端任务保留 **Verify production delivery** 待办。预览每条受影响路由并修复运行时错误。在 Make 环境运行 `figma make verify-deploy`，查验生产路由表并访问生成的公开路由。静态或 ISR 路由显示 `ƒ` 时继续修复。自托管环境走下方生产构建，并验证相关路由。

## Payload

- 开工加载 `payload-framework`。改 schema 前读现有配置、集合和页面，在设计或更改模型、字段、关系、约束、权限或种子数据前加载 `payload-data-modeling`。读写现有内容或种子数据前加载 `payload-content`，并使用该技能指定的数据工具。工具不可用时报告限制，保留真实 Payload 查询。
- 本地 UI 用浏览器状态，服务端无状态计算用 Next.js。持久记录、账号、上传与可编辑内容建模到 Payload。集合写在 `src/collections/`，全局数据写在 `src/globals/`，注册到现行配置并保留 Admins 和 Media。官方插件已负责的功能直接使用其字段。
- 服务器用 `getPayload({ config })`。按 slug 查询用 `findBySlug()`，缺失时 `notFound()`。其他路由键用 `findByField()`。允许空数据和缺失的可选关系。图片作为 Media 上传关系，远程种子图用 `externalURL` 导入。
- 用户侧 Local API 明确 `overrideAccess: false`，并传入已登录的 `user`。遵守生成类型中的 ID 类型。服务端逐字段验证并返回结构化错误。关系资格和业务不变量在集合边界校验。匿名创建权限精确授权，工作流字段限制 `create`/`update`，私有记录配置显式访问规则。
- Admins 专用于管理端。新增普通用户登录、注册、角色、OAuth 或保护页前加载 `payload-auth`。站点用户使用独立的 `users` 集合和已有认证框架。保持站点登录、Payload Admin 和 Figma 自身访问权限独立。
- 现有 schema 的删除、重命名、改类型、关系基数变更、收紧 `required`/`unique` 或批量数据改删，先写清影响与迁移方案，经 owner 确认后执行。能检查时先验证存量数据。Make 版本回滚与数据回滚独立。
- 使用 Payload 的自动类型生成。只有缺失或过期、构建或 HMR 无法生成时才手动生成 import map。改动后检查注册、生成类型、页面查询和类型检查。

## 团队协作与自动化（Alma / 多 Agent 交接）

本仓库允许人类开发者 + 多个 AI Agent 共同开发。所有接手方**先把下面几份文档读完**再动代码：

- `PROJECT-ARCHITECTURE.md` — 架构与产品规划基线。**架构变更必须先写提案、经 noone 批准，才能改代码。**
- `AGENTS.md`（本文件）— 构建、测试、约定、红线与园丁原则。
- `README.md` — 仓库概览与本地运行命令（本地启动详见 `docs/LOCAL-DEV.md`）。

### 仓库优先，不绑定工具

所有上下文放仓库，不依赖任何聊天记录：

```text
AGENTS.md                  构建、测试、约定、红线、园丁原则
PROJECT-ARCHITECTURE.md    架构与审批规则
README.md                  概览与快速入口
docs/LOCAL-DEV.md          本地开发启动步骤
docs/archive/README.md     历史阶段文档归档索引（不要当作实时事实）
GitHub Issues              任务队列
Pull Requests              代码交接
memory/learnings.jsonl     经验记忆（append-only）
```

换任何 Agent（GrokBot、codex、Claude Code……）都能接手。

### 红线

```text
不直接推 main —— 一律走分支 + PR
不跳过 CI
不改架构而不写提案
不碰生产密钥 / .env / 客户数据 / 数据库导出
不同时多人改同一文件
```

### 园丁原则（Code & Docs Gardening）

1. **发现 AI 写歪必先追问误导源头并拔根（修文档/清坏榜样），再改代码**——不要只打补丁而留下误导后续 Agent 的过期说明或坏示例。
2. **已有超 1,000 行文件不再硬塞新逻辑**——需改动时先按职责拆出独立模块、纯函数或子组件，只留薄接入层。
3. **根目录活文档严格保持 `≤5` 份 `.md`**——阶段性规划、迁移笔记与交接文档完成后立即移入 `docs/archive/` 并更新 `docs/archive/README.md`，任务队列放 GitHub Issues。
4. **守住 30 秒核心木桩（`pnpm run check:stakes`）**——每次重构或修文档前后跑通核心路由、活文档断链、敏感字段防泄露、ICP 合规与关键行为门禁（已安装依赖环境实测约 2–6 秒，远低于 30 秒预算；全新裸检出前置 `pnpm install` 另计）。

### 本地校验（提交前必须全过，与 CI 一致）

```bash
pnpm run check:stakes
# 本地 CI 验证用的构建占位变量，不连库：
PAYLOAD_CONFIG_PATH=src/payload.selfhost.config.ts \
PAYLOAD_SECRET=ci-build-placeholder-not-for-runtime \
DATABASE_URI=postgres://fmkj:build-only@127.0.0.1:5432/fmkj \
PUBLIC_URL=http://localhost:3000 \
  sh -c 'pnpm run verify && pnpm build'
```

`verify` 包含格式、ESLint、类型、领域知识库和覆盖率检查。构建前无需改写已指向自托管配置的 `src/payload.config.ts`。使用 [.mise.toml](./.mise.toml) 固定的 Node.js 和 pnpm 版本。

### 交接协议（Agent 之间）

在 Issue 里写清楚，别依赖聊天记录：

```text
已完成
当前分支
下一步
卡在哪里
标记 needs-local   （单积分用完 / 要让本地 Agent 接手时）
```

接手方：读 Issue → 切到同一分支 → 继续做 → 开 PR。**不重做一遍。**

### 团队与协作（Alma 编排）

本项目由一支 managed agent 团队推进，Alma 是编排者：

```text
Alma(主控) ──> fmkj-builder     改代码，跑本地验证(tsc/knowledge:check/build)，交回
           ──> fmkj-reviewer    独立复跑证据，核对交付是否真成立、有无越界（只读）
           ──> developer        通用编码活（无项目特化时用）
           ──> researcher       查证现状 / 方案对比
           ──> designer         交互与视觉方向
           ──> product-manager  需求拆解 / 验收标准
           ──> operator         Alma 运行时配置 / provider
```

铁律：

- **开发与验收分离**：改动完成后交 `fmkj-reviewer` 独立跑证据。PR、报告和调度台回传写「独立验收 PASS」时，必须列出实际执行的独立验收员姓名或 agent 标识、完整验收 SHA 和报告。实现者结果标为「实现者自测」，仅作补充。
- **agent 的汇报是「声明」，不是「结论」**：tsc / build / grep 必须有人真跑过才算数（主控或 reviewer）。
- **架构变更不派给 agent 直接做**：碰模块边界 / 数据模型 / 权限 / 插件归属 / 模板体系的，
  先按 §0.1 写提案等 owner 批准；agent 遇到这类改动应停下来报告，不许擅自改。
- 重活拆成**文件组互不重叠**的并行 agent，各自只对自己文件负责。

### 派单模板（每单默认写死，不用现写）

派实现或验收子代理时，任务提示末尾固定附这四条。2026-11-21 两轮越界之后定的：
某实现代理把证据写进了别的 PR 目录、覆盖了别人 `REPORT.md`、擅自改写 PR 正文塞进未复核的百分比、
还删了已登记到 #199 的死代码；同轮验收员又对平台共享 Postgres 做了 `alter system` 探针（虽即时 reset）；
随后又有验收把共享 55432 实例停掉未恢复，导致后续任务连不上库。

```text
1) 证据目录只写 <日期>/<本 PR 号>/…，写任何别人的 PR 号目录即越界。
   报告首行必须声明：验收 SHA=…、证据目录=…、目录与我的 PR 号一致：是/否。
2) 不许改 PR 正文里没被要求改的部分，尤其不许塞未经独立复核的数字或百分比。
   PR 正文只由该 PR 的实现者或调度台改。
3) 不许顺手删登记在别的工单里的代码（死代码、清理项）。发现就报告，不改。
4) 验收/测试环境必须用**自己的**数据库实例或独立集群（独立 datadir、独立端口）。
   共享实例（如本机 55432 开发库）**只读，且不得启动 / 停止 / 重启** —— 只有它的 owner 能启停；
   发现它没有运行也只报告，不要替它拉起。
   维护备注：共享库由 owner（项目会话）负责保持可用。依赖该库的 CI 在冒烟前自行探测，必要时由 CI 启动已有实例。
   禁止对共享实例执行任何写操作，包括 ALTER SYSTEM 以及随后的 reset ——「改了就是改了」，即便立即还原也算越界。
   报告里声明「未读改启停共享实例：是/否」。
```

对应的验收口径也一并固定：

- 有意改变行为的 PR 必须单列「预期变化 vs 不应变化」，写明变更前后的可观察结果、适用场景和通过条件。派单时带上这节，验收员逐项判断。若基线缺陷用于正对照，明确它应在基线上复现，并以候选结果判断是否修复。
- 验收员**自己重测**被引用的数字（查询次数、耗时、尺寸），不采信 PR 正文；
- 性能类结论在本机高负载下只写「有无可测收益」，不写百分比提速；
- 证据截图用整页或带足够界面上下文，元素级裁剪只能作补充；
- 原始计数容易抖（客户端轮询、后台刷新），**优先给去重后的集合/摘要**，并说明抖动来源。

### 共享结构改动：先自量全部实例

改表格、列宽、公共组件这类**一处改、多处显**的结构时，第一版提交前必须自己量**全部受影响的实例**
（有几张表就量几张、有几个页面就量几个），每处都记录末列/整行宽度与整体宽度，再推 PR。

窄范围验收只能确认「已发现的问题修好了」，它不负责替你找「还有哪张没量」。
2026-11-21 #207 的教训：只量了客户表末列就推修复，漏掉 AI 会话表被长文本撑到 1782px（原生 965px），多返工一轮。

### 阶段与自主范围（Alma）

Alma 在两种阶段里有不同的自主度，**判定由 Alma 自己完成**：

```text
有「新功能 / 新插件」提出，且未达 noone 完全认可  →  开发阶段（自主度高）
否则                                            →  维护阶段（常规自主）
```

- **开发阶段**：从 GitHub Issues / 代码缺口挑任务并排序；可做相关改进（顺手修 bug、补测试、加 CI）；
  连续推 PR 不必每步回报。**但「做成什么样算好」必须问 noone，不能自己定标准验收自己。**
- **维护阶段**：以明确请求为主，不主动扩张范围；实现细节仍自决，不必事事请示。
- 两个阶段都不变：**架构变更先写提案等批**（见 §红线）。

完整历史规则归档见 [`docs/archive/PHASES.md`](./docs/archive/PHASES.md)。

<!-- ASTRYX:START -->

Astryx v0.7.11 · 174 components
CLI: run every command as `pnpm exec astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";

WORKFLOW — start every page from a template, never from scratch:

1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx template <Block>` for parts it lacks; `astryx component <Name>` to read props before using one.
   Changing an existing page? Keep it: skip step 2 and add blocks/components inside its sections.
   Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.

RULES:

- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then Tailwind utilities backed by tokens. No raw hex/px.
- Palettes and custom colors go through the theme, never :root overrides. Run `astryx theme add <slug>` to import; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any style={{…}}, raw <div>/<span>, imported .css/@apply, or hardcoded/arbitrary value (bg-[#fff], p-[13px]) with the component or a token-backed utility.

`astryx help` lists every command. Key ones beyond the workflow:
search "<query>" find any component / hook / doc / template
discover <words> integrations you could add
docs <topic> getting-started, principles, tokens, theme … (`astryx docs` lists all)
docs cli commands and API reference
docs authoring build an integration package, and every field it holds
upgrade --from <old version> --apply run after a dependency bump
<!-- ASTRYX:END -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
