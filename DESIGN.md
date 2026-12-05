---
version: 2.0
name: Eevee-Linear-Minimal
description: >
  Eevee（繁梦空间）纯桌面全屋智能设计、画图与精准报价工作台的设计系统规范。
  以 VoltAgent/awesome-design-md 中的 linear.app 为核心基底，采用冷白/淡灰（Light）与深空黑（Dark）
  双主题四阶表面梯、1px 极细发丝分隔线、薰衣草靛蓝（#5E6AD2）唯一焦点点缀，并严格执行「极简防堆砌铁律」。
colors:
  primary: '#5e6ad2'
  primary-hover-light: '#4e5ac2'
  primary-hover-dark: '#828fff'
  on-primary: '#ffffff'
  success: '#27a644'
  warning-light: '#d9822b'
  warning-dark: '#e5a93c'
  destructive-light: '#e5484d'
  destructive-dark: '#f26368'
  light:
    canvas: '#f6f7f7'
    surface-1: '#f5f6f6'
    surface-card: '#ffffff'
    surface-2: '#eceef2'
    hairline: '#e4e6eb'
    hairline-strong: '#d0d4df'
    ink: '#111318'
    fg-secondary: '#3c414b'
    muted: '#6c727f'
    muted-subtle: '#8a8f98'
  dark:
    canvas: '#08090a'
    surface-1: '#0f1011'
    surface-2: '#141516'
    surface-3: '#18191a'
    surface-4: '#191a1b'
    hairline: '#23252a'
    hairline-strong: '#34343a'
    ink: '#f7f8f8'
    fg-secondary: '#d0d6e0'
    muted: '#8a8f98'
    muted-subtle: '#62666d'
typography:
  sans: "Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', ui-sans-serif, sans-serif"
  mono: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace"
  headline:
    size: '1.5rem'
    weight: 600
    letterSpacing: '-0.025em'
  title:
    size: '0.9375rem'
    weight: 600
    letterSpacing: '-0.015em'
  body:
    size: '0.875rem'
    weight: 400
    lineHeight: 1.5
  label:
    size: '0.75rem'
    weight: 500
  data:
    size: '0.875rem'
    weight: 600
    fontFeature: 'tnum'
rounded:
  xs: '4px'
  sm: '6px'
  md: '8px'
  lg: '12px'
  xl: '16px'
  full: '9999px'
shell:
  topbarHeight: '40px'
  sidebarExpanded: '220px'
  sidebarCollapsed: '52px'
  rightDockMaxCount: 1
  rightDockDefault: 'closed'
  macosSafeLeft: '78px'
  windowsSafeRight: '138px'
---

# Eevee Design System（Linear 极简双主题）

> 基准来源：`VoltAgent/awesome-design-md/design-md/linear.app/DESIGN.md`（经业主桌面办公双主题适配）。  
> 适用范围：Eevee 桌面客户端与工作台（`(workspace)`）全部界面、Electron 窗口壳（`desktop/`）与组件主题。  
> 红线例外：点位图设备类别色（`src/lib/device-types.ts`）、白纸 A4 交付预览（`[data-doc-style]`）、以及保留的线上导出/分享/打印/下载与小程序/MCP 路由不受裁剪。

---

## 0. 极简防堆砌铁律（最高优先级）

所有界面改动与新增功能**必须**遵守以下四条减法规则，违反任意一条视为设计不合格：

1. **默认双栏，右侧栏默认全关**：
   - 进入任意工作台页面时，默认**只**显示「可折叠细侧栏（220px / 52px）+ 通透主内容区」。
   - 右侧详情/检查器与停靠式 AI 副驾**默认全部收起**，绝不四栏并开或把右侧栏默认挂满屏幕。
2. **右侧面板严格互斥（同屏 ≤ 1）**：
   - 详情/毛利面板（`detail`）与 AI 副驾（`ai`）共用唯一的右侧状态槽，同屏**最多同时展开 1 个右侧面板**。
   - 按 `⌘I` 或点击顶栏 AI 开关展开 AI 副驾时，自动收起其他右侧详情抽屉；打开详情抽屉时，自动收起 AI 副驾。
3. **砍掉文字噪音，留出线性呼吸感**：
   - 取消页面标题下方的解释性长副标题、长引导横幅与说明性废话句。
   - 取消重复主按钮（例如侧栏顶部与页面右上角不再同时摆两颗「+ 新建项目」）。
   - 取消无效标签墙与装饰统计卡片墙（桌面端工作区内禁止泄露「客户端可用」导流绿标签，彻底移除右下角网站悬浮客服圆球 `AiFloatingBubble`）。
   - 导航、按钮与筛选文案保持 **2–4 字**（最多简短词组），确保界面大块留白与扫读速度。
4. **40px 单层融合顶栏**：
   - 工作台只保留 **唯一 1 层 40px 融合顶栏**（macOS 左侧预留 ≥ 76px，实际 78px；Windows 右侧预留 138px 原生窗口控制区）。
   - 项目内页的面包屑（`项目 / <项目名>`）与 5 板块导航（`1 信息 … 5 归档`）在桌面端直接并入这 1 层 40px 顶栏，彻底消灭 132px 三层顶栏堆叠。

---

## 1. 双主题表面梯与色彩系统

全局统一 Linear 语义 Token（`src/app/(frontend)/styles.css` + `src/themes/fanmeng/fanmengTheme.ts` + `desktop/src/window-chrome.js`），严禁组件内部硬编码暖纸黄、旧冷灰、Astryx 蓝（`#0074e2`）或刺眼大黑/惨白反色胶囊。

### 1.1 浅色主题（Linear Light — 默认白天主力）

| Token                           | 色值      | 用途                                                                                    |
| ------------------------------- | --------- | --------------------------------------------------------------------------------------- |
| `--canvas`                      | `#F6F7F7` | 主工作区冷白底床                                                                        |
| `--background` / `--sidebar`    | `#F5F6F6` | 40px 融合顶栏、220px/52px 侧栏、停靠 AI 副驾底色（与 `desktop` Light overlay 严格一致） |
| `--card` / `--popover`          | `#FFFFFF` | 表格容器、卡片、浮层、⌘K 命令面板                                                       |
| `--subtle` / `--muted`          | `#ECEEF2` | 表头、次级分组、悬停底、分段控件轨道                                                    |
| `--border` / `--sidebar-border` | `#E4E6EB` | `1px` 极细发丝分割线（顶栏底、侧栏右、卡片与表格行）                                    |
| `--border-strong` / `--input`   | `#D0D4DF` | 控件边框、输入框与聚焦前描边                                                            |
| `--foreground`                  | `#111318` | 主标题、表内主键与重要数值                                                              |
| `--fg-secondary`                | `#3C414B` | 次级正文、次按钮文字                                                                    |
| `--muted-foreground`            | `#6C727F` | 说明标签、占位文字、次要元信息                                                          |
| `--primary`                     | `#5E6AD2` | 唯一品牌强调色：主 CTA 按钮、选中焦点环、当前激活标志（hover `#4E5AC2`）                |
| `--success`                     | `#27A644` | 报价已确认、毛利健康、连接在线指示                                                      |

### 1.2 深色主题（Linear Dark — 暗房高专注）

| Token                           | 色值      | 用途                                                                                      |
| ------------------------------- | --------- | ----------------------------------------------------------------------------------------- |
| `--canvas`                      | `#08090A` | Linear 深空近黑工作台底床                                                                 |
| `--background` / `--sidebar`    | `#0F1011` | Surface 1：40px 顶栏、侧栏、停靠 AI 副驾（与 `desktop` Dark overlay 严格一致）            |
| `--card`                        | `#141516` | Surface 2：卡片、表格面板（可配顶部 `1px` 微光边 `inset 0 1px 0 rgba(255,255,255,0.05)`） |
| `--popover` / `--subtle`        | `#18191A` | Surface 3：表头、下拉浮层、⌘K 命令面板、悬停态                                            |
| `--border` / `--sidebar-border` | `#23252A` | `1px` 极细发丝分割线                                                                      |
| `--border-strong` / `--input`   | `#34343A` | 控件强描边、激活标签边框                                                                  |
| `--foreground`                  | `#F7F8F8` | 高对比正文与主标题                                                                        |
| `--fg-secondary`                | `#D0D6E0` | 次级信息文字                                                                              |
| `--muted-foreground`            | `#8A8F98` | 次要标签、占位符、快捷键提示                                                              |
| `--primary`                     | `#5E6AD2` | 唯一品牌强调色：主 CTA 按钮、选中焦点、品牌标识（hover `#828FFF`）                        |
| `--success`                     | `#27A644` | 唯一状态绿                                                                                |

### 1.3 禁令（Don'ts）

- 禁止将 `#5E6AD2` 用作整张大卡片、整条表格或大区块的铺满底色（仅用于主按钮、品牌小标、小尺寸高亮指示与焦点环）。
- 禁止在同一工具栏出现 2 个以上彩色重点；主操作以外按钮维持中性灰白/暗灰线框。
- 禁止用大黑底白字或纯白底黑字的巨大漂浮圆胶囊（如旧版反色 `MarginCapsule` 与大圆悬浮客服球）。
- 禁止在深色模式下使用纯黑 `#000000` 画布；必须保持 `#08090A` → `#0F1011` → `#141516` → `#18191A` 明度阶梯。

---

## 2. 排版、几何与数字纪律

- **字体族**：拉丁与数字使用仓内自托管可变 `Inter`（带光学尺寸轴），中文链路 `'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC'`；等宽标签、型号 SKU 与快捷键徽标使用 `'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace`。
- **字重天花板**：主标题 `600`（配合 `-0.02em` ~ `-0.025em` 负字距）、交互按钮 `500`、正文 `400`；页面避免过多 700+ 粗重块。
- **等宽数字**：全部金额、报价行小计、毛利率、点位数、快捷键提示统一开启 `tabular-nums` 且右对齐。
- **圆角刻度（Linear 精密克制）**：
  - 小标签 / 快捷键徽标：`4px`–`6px`（`rounded-sm` / `rounded-md`）
  - 主/次按钮、输入框、命令条项：`8px`（`rounded-md` / `--radius-element`）
  - 表格容器、卡片与命令弹窗：`12px`（`rounded-lg` / `--radius-container`）
  - 主按钮**不用** 9999px 全圆胶囊，维持 `8px` 利落工程直角微圆。
- **层级与阴影**：深色主题依靠四阶表面明度 + `1px` `#23252A` 细线分层（禁用浓重外阴影）；浅色主题采用 `#F6F7F7` / `#F5F6F6` / `#FFFFFF` + `1px` `#E4E6EB` 与极轻微 `0 1px 2px rgba(17, 19, 24, 0.04)` 托底。

---

## 3. 核心桌面壳层结构与快捷键

1. **40px 单层融合顶栏（`.desktop-topbar`）**：
   - 左侧：侧栏折叠开关、历史后退/前进按钮、精简面包屑（项目外：`工作台 / <板块>`；项目内：`项目 / <项目名>` + 5 阶段紧凑切换）。
   - 中间：居中 **`⌘K`** 全局命令面板触发条（跳页面、搜项目、新建项目、切浅深、呼出 AI）。
   - 右侧：精简 **`AI ⌘I`** 开关（默认收起）+ 极简浅/深/系统主题切换。
2. **可折叠细侧栏（`AppSidebar`）**：
   - 宽度：`220px`（展开）/ `52px`（收起），状态持久化。
   - 收敛两组核心入口：**「工作区」**（项目 / 产品库 / 模板中心）与 **「工具」**（智能家居 / 名片 / 全部工具）。
   - 底部：账户菜单 + 桌面客户端菜单（仅桌面桥渲染）+ 设置菜单。
3. **按需停靠 AI 副驾（`AiSidebarDock`）**：
   - 默认不渲染/关闭，不占画布宽度、不悬浮遮挡右下角内容。
   - 通过顶栏按钮或 `⌘I` 展开在右侧固定停靠位（`340px` 宽、`1px` 左分隔线），按 `Esc` 或再次 `⌘I` 收起。

---

## 4. 校验与交付门禁

- 格式 / 语法 / 类型 / 知识库：`pnpm exec oxfmt --check`、`pnpm exec eslint . --max-warnings 0`、`pnpm exec tsc --noEmit`、`pnpm run knowledge:check`
- 单元与桌面壳：`pnpm run test:coverage`、`pnpm --dir desktop run check`
- 构建与实机浏览：`pnpm build`、`node e2e/smoke.mjs` 及 Playwright `1440×900` 浅/深默认收起态 + `⌘K` / `⌘I` 实拍自检
