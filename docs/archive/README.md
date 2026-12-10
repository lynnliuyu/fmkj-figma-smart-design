# 归档文档索引（`docs/archive/`）

本目录存放已完成、已迁移或阶段性交接的历史规划/笔记文档（自 Issue #368 Phase A 起从仓库根目录移出，保持根目录只保留 `≤5` 份活文档）。
**开发当前代码时不要以本目录文档作为实时依据**；遇到事实冲突，以当前源码、`AGENTS.md`、`PROJECT-ARCHITECTURE.md` 与 GitHub Issues/PRs 为准。

| 文档                                               | 原位置                                | 主题 / 历史阶段                    | 归档原因                                  |
| :------------------------------------------------- | :------------------------------------ | :--------------------------------- | :---------------------------------------- |
| [2026-11-13-night-p5.md](./2026-11-13-night-p5.md) | `docs/archive/2026-11-13-night-p5.md` | 2026-11-13 Astryx 夜间 P5 执行计划 | 原先已归档的历史阶段计划                  |
| [ARCHITECTURE-MAP.md](./ARCHITECTURE-MAP.md)       | `ARCHITECTURE-MAP.md`                 | 早期目录与架构速览草稿             | 与 `PROJECT-ARCHITECTURE.md` 重复且已过期 |
| [ASTRYX-MIGRATION.md](./ASTRYX-MIGRATION.md)       | `ASTRYX-MIGRATION.md`                 | Astryx P1–P4 迁移总笔记            | 历史迁移阶段已完成                        |
| [ASTRYX-P4-NOTES.md](./ASTRYX-P4-NOTES.md)         | `ASTRYX-P4-NOTES.md`                  | Astryx P4 API 对照与踩坑笔记       | 历史迁移阶段已完成                        |
| [AUTOMATION-TEAM.md](./AUTOMATION-TEAM.md)         | `AUTOMATION-TEAM.md`                  | 早期自动化团队角色与心跳协作设想   | 已由现行多 Agent / 巡检体系取代           |
| [B-PLAN-HANDOFF.md](./B-PLAN-HANDOFF.md)           | `B-PLAN-HANDOFF.md`                   | B 计划阶段交接文档                 | 一次性交接完成，无持续参考价值            |
| [DESIGN.md](./DESIGN.md)                           | `DESIGN.md`                           | 早期界面与交互设计笔记             | 历史设计草稿，已被现行页面与主题覆盖      |
| [HEARTBEAT.md](./HEARTBEAT.md)                     | `HEARTBEAT.md`                        | 早期单 Agent 心跳巡检清单          | 历史工作流已过期                          |
| [INFRA-MAP.md](./INFRA-MAP.md)                     | `INFRA-MAP.md`                        | 早期部署与基础设施分布图           | 已迁至自托管架构，旧地图过期              |
| [P4-HANDOFF.md](./P4-HANDOFF.md)                   | `P4-HANDOFF.md`                       | P4/P5 阶段交接文档                 | 一次性交接完成                            |
| [PHASES.md](./PHASES.md)                           | `PHASES.md`                           | 开发阶段 / 维护阶段自主范围旧规则  | 已归档，核心约束保留在 `AGENTS.md`        |
| [PLAN-CANVAS.md](./PLAN-CANVAS.md)                 | `PLAN-CANVAS.md`                      | 早期 tldraw 导出的规划画布         | 历史规划快照                              |
| [PLAN-GRAPH.md](./PLAN-GRAPH.md)                   | `PLAN-GRAPH.md`                       | 节点图只读摘要快照（77 KB）        | 已由 GitHub Issues 替代                   |
| [PLAN-MAP.md](./PLAN-MAP.md)                       | `PLAN-MAP.md`                         | 手写思维导图规划                   | 已由 GitHub Issues 替代                   |
| [PLAN.md](./PLAN.md)                               | `PLAN.md`                             | 早期待办总表                       | 已由 GitHub Issues 替代                   |
| [PRODUCT.md](./PRODUCT.md)                         | `PRODUCT.md`                          | 早期产品定位备忘                   | 与 `PROJECT-ARCHITECTURE.md` 重叠且过期   |
| [WORKLOG.md](./WORKLOG.md)                         | `WORKLOG.md`                          | 2026-11 月份历史开发流水账         | 历史流水，应从 git log 与 PR 记录追溯     |

> 本地开发启动手册已从根目录迁至 [`docs/LOCAL-DEV.md`](../LOCAL-DEV.md)（非归档，仍在积极维护）。

## 从 `docs/` 归档的阶段记录

| 文档                                                     | 原路径                                 | 归档原因                                |
| :------------------------------------------------------- | :------------------------------------- | :-------------------------------------- |
| [第一阶段交付说明](./DELIVERY-2026-11-09.md)             | `docs/DELIVERY-2026-11-09.md`          | 2026-11-09 的截图与一次性交付记录       |
| [界面简化盘点](./UI-SIMPLIFICATION-AUDIT.md)             | `docs/UI-SIMPLIFICATION-AUDIT.md`      | #199 早期页面盘点，页面状态以源码为准   |
| [重页减法清单](./UI-SIMPLIFICATION-B-PLAN.md)            | `docs/UI-SIMPLIFICATION-B-PLAN.md`     | #199 当时的备选方案，后续范围以工单为准 |
| [Astryx 迁移执行记录](./astryx-migration-execution.md)   | `docs/astryx-migration.md`             | #180 第一至第三批的迁移与验证快照       |
| [P5 DropdownMenu 评估](./p5-dropdown-menu-assessment.md) | `docs/p5-dropdown-menu-assessment.md`  | 针对当时调用点的阶段评估                |
| [P5 小适配层评估](./p5-small-adapters-assessment.md)     | `docs/p5-small-adapters-assessment.md` | 2026-11-19 的阶段评估                   |
