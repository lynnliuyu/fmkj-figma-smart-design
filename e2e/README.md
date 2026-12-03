# e2e —— 页面冒烟测试

## 为什么有它

CI 原有六道门禁（`oxfmt` / `eslint` / `tsc` / `knowledge:check` / `vitest` / 生产构建）
**全部只看代码，看不到页面**。2026-11-08 那批 bug 就是活例子：

> 类型过了、84 个单测过了、生产构建过了 —— 但页面照样把内部枚举名
> `智能switch-2设备` 印到客户合同上；侧边栏也看不出当前在哪一页。

这七类问题**没有一类能被当时那六道门禁发现**。所以加了这一层：
起真实 PostgreSQL + 真服务 + 真浏览器（Playwright），断言用户能感知的东西。

## 断言什么

| #   | 断言                                | 拦住的真实事故                            |
| --- | ----------------------------------- | ----------------------------------------- |
| 1   | 没有 console 错误 / 页面异常        | 组件抛错、水合失败                        |
| 2   | 没有卡在骨架屏                      | 2026-11-08「所有工作台页面卡在骨架屏」    |
| 3   | 页面真的渲染出内容（文字 ≥ 150 字） | 页面空白                                  |
| 4   | 没有横向滚动条                      | 窄屏溢出                                  |
| 5   | 没有加载失败的图片                  | 图片 404                                  |
| 6   | 关键文案存在                        | 页面渲染错页                              |
| 7   | **客户可见处不出现内部枚举名**      | `智能switch-2设备` / `DEMO-SWITCH-2` 泄漏 |

第 7 条是业务红线：这些字符串一旦出现在客户看的合同、方案、首页上，
专业度直接崩掉，而类型系统和单测都看不见它。

## 怎么跑

```bash
# 1. 起库并迁移（本地开发库在 55432）
PG=/Users/noonebook/.paperclip/cli/installs/npm/2026.916.1/node_modules/@embedded-postgres/darwin-arm64/native/bin
$PG/pg_ctl -D ~/.fmkj-dev-db -o "-p 55432 -k /tmp" -l /tmp/pg-fmkj.log start
pnpm exec payload migrate

# 2. 造种子数据（幂等，重复跑不炸）
pnpm exec payload run --input '{"scriptPath":"scripts/seed-smoke.ts"}'

# 3. 起服务（用项目提供的脚本，它会把环境变量配齐）
bash scripts/dev-local.sh

# 4. 跑冒烟
SMOKE_PROJECT_ID=<种子脚本输出的 ID> pnpm smoke

# 只跑部分页面
pnpm smoke 项目 模板
```

## 环境变量

| 变量                         | 默认                            | 说明                                  |
| ---------------------------- | ------------------------------- | ------------------------------------- |
| `SMOKE_BASE`                 | `http://localhost:3000`         | 目标地址                              |
| `SMOKE_EMAIL` / `SMOKE_PASS` | `demo@fmkj.local` / `demo12345` | 测试账号                              |
| `SMOKE_PROJECT_ID`           | 空                              | 项目子页用的项目 ID；不传则跳过这些页 |
| `SMOKE_OUT`                  | `/tmp/fmkj-smoke`               | 失败截图与明细的输出目录              |

## CI 里怎么接

`.github/workflows/ci.yml` 的 `smoke` job：起 `postgres:18` service →
`payload migrate` → `seed-smoke.ts` → 装 Chromium → 起 dev server 等就绪 →
`node e2e/smoke.mjs`。失败时把截图与 dev 日志作为 artifact 上传。

## 个人 MCP 户型图复测

在独立工作树内使用全新的本地 PostgreSQL 实例（独立数据目录和端口），配置 `DATABASE_URI`、`PAYLOAD_SECRET`、`PAYLOAD_CONFIG_PATH=src/payload.selfhost.config.ts`、`PUBLIC_URL` 和独立 `MEDIA_DIR`。运行 `pnpm exec payload migrate`、`pnpm exec payload generate:importmap` 和 `pnpm build`，将 `.next/static` 和 `public` 复制到 standalone 对应目录。

- 服务和用例都设置 `MCP_TEST_DISPOSABLE_DB=1`、`MCP_TEST_BASE`（服务仅监听 `127.0.0.1`）、`HARNESS_MCP_ENABLED=1`。用临时本地测试密钥设置 `MCP_TEST_LEGACY_KEY`，服务端通过 `HARNESS_MCP_KEYS` 将同一密钥绑定一个合成用户 ID。
- 验证两条路径时，设置 `MCP_TEST_VISION_LOG` 为新建空文件的绝对路径，服务端设置 `NEWAPI_BASE_URL=https://vision.test.invalid/v1`，给 `NEWAPI_API_KEY` 设置该隔离进程专用的随机测试值。使用 `node --import ./e2e/mcp-vision-mock.mjs .next/standalone/server.js` 启动服务。预加载拦截所有外部请求并计数，调用用例为 `node e2e/mcp.mjs`。
- 单独复跑已获授权的真实视觉提供方时，使用隔离服务的真实模型配置启动标准 standalone，设置 `MCP_TEST_REAL_VISION=1`，省略预加载和 `MCP_TEST_VISION_LOG`。
- 设置 `MCP_TEST_SCREENSHOTS` 为独立证据目录时，脚本用 Chromium 打开实际点位图和设置页。图纸采用仓库中的 `public/demo-plans/gy-1f-showcase.png`。

## 图纸上传与对话复测

用全新、已迁移的本地 PostgreSQL 和 standalone，启动方式同上一节。服务和用例均设置 `MCP_TEST_DISPOSABLE_DB=1`、`AI_VISION_SMOKE=1`、`MCP_TEST_BASE`、`MCP_TEST_VISION_LOG` 和 `DATABASE_URI`。用新的空日志文件，服务端给 `DEEPSEEK_API_KEY` 与 `DASHSCOPE_API_KEY` 设置隔离测试值，并用 `node --import ./e2e/mcp-vision-mock.mjs .next/standalone/server.js` 启动。执行 `node e2e/vision-upload-chat.mjs`，检查通用附件与明确图纸入口各一次视觉请求、图纸正常落点，以及模拟上游返回 503 时的提示和持久化状态。

## 小程序需求估算复测

将 `QA_BASE_URL` 和 `DATABASE_URI` 指向隔离的 loopback standalone 和全新 PostgreSQL 实例。完成迁移后设置 `QA_DISPOSABLE_DB=1`，运行 `node e2e/need-estimator.mjs <证据目录>`。脚本写入合成目录，检查档位、生态、设备与场景，验证数量保存、报价预览和顾问提交使用同一估算。

用微信开发者工具复测时，将 `miniprogram/` 复制到独立目录，只在副本中将 `BASE_URL` 改成隔离服务，关闭域名校验。用开发者工具 CLI `auto --project <副本> --auto-port <独立端口> --trust-project`，运行脚本时传入 `QA_AUTOMATOR_WS=ws://127.0.0.1:<独立端口>` 和 `QA_AUTOMATOR_MODULE`（`miniprogram-automator` 的安装路径）。脚本会从清单入口实际点击数量按钮并保存整屏截图。

## 点位图设备范围复测（#287）

在独立 PostgreSQL 实例上迁移并运行 `scripts/seed-smoke.ts`，以 loopback standalone 启动生产构建。使用种子脚本给出的 `SMOKE_PROJECT_ID`，明确指定 `SMOKE_BASE` 和 `QA_DISPOSABLE_DB=1`，运行 `node e2e/issue287-device-coverage.mjs <证据目录>`。脚本会替换这个合成项目的点位图并同步其报价，验证鼠标拖拽、数值输入、保存并刷新、比例标定、显示设置以及 PNG/PDF 导出。

## 两个曾经踩过的坑

1. **`fullPage: true` 截图对 lazy-load 图片不可靠。**
   即使图片在浏览器里已解码完（`complete: true`, `naturalWidth > 0`），
   整页截图仍可能把它们画成空白框。所以本脚本只用视口截图，
   需要图片证据时用 `elementHandle.screenshot()` 单独截元素。

2. **未登录上下文必须新建 `browser.newContext()`。**
   同一个 context 里的 page 共享 cookie，用它开的新页仍是登录态，
   测不出「未登录访问 `/login`」的真实行为。
