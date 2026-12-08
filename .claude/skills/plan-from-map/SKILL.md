---
name: plan-from-map
description: '把 noone 在规划导图里写下的规划，转成可执行、可交接的开发任务。当 noone 说「按图上的规划安排开发」「看看我新加了什么模块」「把导图里的想法拆成任务」「把导图同步成 Issue」，或开工前需要知道当前全景与优先级时使用。'
---

# 从思维导图排开发

> 注（Issue #368）：待办队列已迁至 GitHub Issues，原根目录规划/历史文档已归档至 `docs/archive/`（见 `docs/archive/README.md`）仅供历史溯源，请以当前源码、`PROJECT-ARCHITECTURE.md` 与 GitHub Issues 为实时依据。

## 这张图是什么

规划背景参考与实时队列：

- `PROJECT-ARCHITECTURE.md` — 架构与产品基线，**架构变更的审批规则在这里**。
- `GitHub Issues` — 当前实时任务队列（替代原归档文档 `docs/archive/PLAN.md`）。
- `docs/archive/PLAN-CANVAS.md` / `docs/archive/PLAN-MAP.md` — noone 导出的历史 tldraw/思维导图规划快照（仅供对照历史背景，不再手工维护）。

## 什么时候用

- noone 说「按图安排开发」「我加了模块」「把想法拆成任务」。
- 每次开工选 task 前，先对照当前阶段（见 `AGENTS.md`，历史版本见 `docs/archive/PHASES.md`）。
- 一段工作收尾时，同步关闭或更新对应 GitHub Issue。

## 状态标记的读法

| 图上的标记 | 含义                  | agent 该做什么                               |
| ---------- | --------------------- | -------------------------------------------- |
| `[x]`      | 已有 / 已做完         | 只当背景，**不重做**；发现与代码不符就报偏差 |
| `[~]`      | 正在做                | 先查分支和 PR，**接着做**，别另起一条        |
| `[ ]`      | 想做、还没开始        | 可挑，先拆成 Issue 再动手                    |
| `[?]`      | 拿不准，等 noone 拍板 | **攒着一次问清**（见下），不要自己定标准     |
| `[新]`     | 新想法，没评估        | 先做可行性判断和影响面，再问要不要排期       |

## 怎么做

1. **先读，不改代码。** 先看当前开放的 GitHub Issues + `PROJECT-ARCHITECTURE.md` + `AGENTS.md`（若 noone 指定读历史画布，则读 `docs/archive/PLAN-CANVAS.md` / `docs/archive/PLAN-MAP.md`）。
2. **对齐差异。** 图上写的 `[x]` 若在代码里找不到，或代码里已有但图上没有，先列出来，不要默默改归档文件。
3. **把 `[新]` 的模块拆成任务。** 每个模块至少回答四件事，写进 Issue 任务描述：
   - 给谁用（哪个角色、哪个场景）
   - 解决什么痛点（对照 `PROJECT-ARCHITECTURE.md` 与 `docs/archive/PRODUCT.md` 产品原则）
   - 落在 核心 / 插件 / AI 哪一类（三类边界见 `PROJECT-ARCHITECTURE.md` §1）
   - 验收怎么算过（可观测的结果，不是「做完了」）
4. **分类，别抢跑。**
   - 纯展示、纯前端、已有插件内的小改动 → 可直接排期。
   - 碰 **模块边界 / 数据模型 / 权限 / 插件归属 / 模板体系** → **先写提案给 noone 批**，在 Issue 中标明待拍板，不写代码（`AGENTS.md` 红线）。
   - 涉及扣积分 → 先读 `.claude/skills/verify-credit-ledger/SKILL.md`，动完必须过它的检查。
   - 涉及点位图保存 / 草稿并发 → 先读 `.claude/skills/verify-point-map-save/SKILL.md`。
5. **交接。** 一个任务一个分支一个 PR，PR 里写明关联的 GitHub Issue。开发与验收分离：写代码的 agent 不能自己宣布通过。

## 问 noone 的规矩

- `[?]` 的问题**攒起来一次问清**，别边做边刷屏。
- 每个问题给 2–3 个选项 + 你推荐哪个 + 为什么，别问开放式问题。
- 架构类问题不问就直接做 = 违规，即使看起来很小。

## 图的渲染（可选）

要看历史思维导图折叠视图（只在本地看，HTML 不入库）：

```bash
npx markmap-cli@latest docs/archive/PLAN-MAP.md -o plan-map.html --no-open --offline
```

`--offline` 把依赖内联，产物可离线打开。`plan-map.html` 是构建产物，不提交。

## 不要做的事

- 不要修改已归档的历史规划快照；活跃任务统一走 GitHub Issues。
- 不要把 `[新]` 直接当已批准的需求开工。
- 不要为了对齐图去改架构；图服从架构基线，不是反过来。
