# 迁移回滚（`payload migrate:down`）操作规范

> 适用：本仓库自托管 PostgreSQL + Payload 4.0.0-beta.4。
> 本文所有数字来自 2026-12-01 的一次性 PG17 容器实测，证据在
> `.artifacts/2026-12-01/247/`（`recovery/`、`shape/`）。

## 1. `migrate:down` 到底做了什么

- 只回滚**最后一批**（`payload_migrations` 里 `batch` 最大的那些记录）。
- **每条迁移各自一个事务**：`payload@4.0.0-beta.4` 的 `migrateDown()` 对每个迁移
  `initTransaction → down() → 删除账本记录 → commitTransaction`。
- 因此一批里若有第 N 条失败，前 N-1 条**已经提交**，数据库停在「半回滚」状态，
  既不是回滚前，也不是回滚后。

实测有两条不同的路径，损失差得很远，必须分开说：

**路径 A：整批回滚中断（损失大）** —— 一次 `migrate` 把 20 条迁移写成同一批，
`migrate:down` 逆序执行，到第 12 条 `20261102_081320_scenes_templates_delivery_sync` 失败
（`caused by: error: constraint "payload_locked_documents_rels_scenes_fk" … does not exist`），
此前 11 条已经提交：

| 阶段             | 表数    | 列数     | 账本条数 |
| ---------------- | ------- | -------- | -------- |
| 回滚前           | 157     | 1410     | 20       |
| 中断后（exit 1） | **127** | **1100** | **9**    |

**路径 B：目标迁移自己就是该批第一条（损失为零）** —— 把 `20261030_115036_dual_sync`
单独放成一批（批次 1 = 它之前的迁移，批次 2 = 只有它），`migrate:down` 处理的第一条就是它，
失败时**一条都没提交**：

| 阶段             | 表数 | 列数 | 账本条数 |
| ---------------- | ---- | ---- | -------- |
| 回滚前           | 79   | 680  | 2        |
| 中断后（exit 1） | 79   | 680  | 2        |

也就是说：**半回滚的严重程度取决于失败的那条在批内排第几**。排在最后（逆序第一个）就什么都不丢；
排在中间就要承担它之前那些迁移被回滚、数据被 DROP 的后果。

路径 A 的数字与 #247 记录的现场一致（账本 9、表 127）。**数据是丢了的**：被回滚掉的那些
迁移已把表 DROP 掉。

## 2. 中断后怎么恢复（两条路，都实测过）

### 路线 A：前向 `migrate`（快，但丢数据）

```bash
pnpm exec payload migrate     # 把账本里没有的迁移重新应用
```

实测（路径 A 的中断现场）：表数 `127 → 157`、列数 `1100 → 1410`、账本 `9 → 20`，
`recovery-baseline-fullbatch/rec-fullbatch-forward-verdict.txt` = `schema-recovered-by-forward-migrate=yes`
（表/列快照与回滚前逐行相同）。

**但只恢复结构**：那些被 DROP 又重建的表是空的。适用于「业务数据在其他表、
或这批表本来就可以重建」的场景。

### 路线 B：用回滚前的备份恢复（唯一保数据的方式）

```bash
# 1) 回滚前先备份（务必，见 §3）
sudo /opt/fmkj/bin/fmkj-backup.sh --db-only

# 2) 中断发生后，不要在前向 migrate 上反复试；直接用备份重建
docker exec -i <pg> createdb -U <user> <newdb>
docker exec -i <pg> pg_restore -U <user> -d <newdb> < dump 文件

# 3) 校验：表/列快照必须与回滚前逐行相同
```

实测：`pg_restore` 到新库后 exit 0、表数 157、
`recovery-baseline-fullbatch/rec-fullbatch-restore-verdict.txt` = `schema-identical-to-original=yes`。

## 3. 回滚前必做（硬性）

1. **备份并校验**：`deploy/backup.sh --db-only`（内部会跑 `pg_restore --list` 校验，
   半截 dump 也能解压，不校验看不出来）。
2. **只在能停写的时间窗回滚**，并记录回滚前的表数/列数/账本条数，作为恢复判定基准。
3. **优先一次只回滚一批**。本项目历史上 `migrate` 读的是 `migrationDir` 目录
   （不是 `migrations/index.ts`），所以「哪几条在同一批」取决于当时目录里有哪些文件；
   真要精确控制，先 `SELECT batch, name FROM payload_migrations ORDER BY batch, name`
   看清批次再动。
4. **全部回滚到底之后不要再调 `migrate:down`**：账本表本身已随最后一批删掉，
   再调会报 `relation "payload_migrations" does not exist`（实测 `shape-down-empty` exit 1）。
   此时要恢复只能走 §2 的备份路线。

## 4. 生产形状下逐批回滚的实测结果

按生产形状分批（5 次 `migrate`，每批都是真实的一次部署；**不手改账本 batch**）：

| 步骤              | 结果                                                                        |
| ----------------- | --------------------------------------------------------------------------- |
| `shape-up-1..5`   | 全部 exit 0，账本批次 1..5                                                  |
| `shape-down-5..1` | 全部 exit 0（逐批回滚，包含本次修的 4 处迁移所在批次）                      |
| 回滚到底          | 表 0、列 0、账本无                                                          |
| `shape-reup-1..5` | 全部 exit 0，回到 `tables=157 cols=1410 ledger=20`，schema 与回滚前逐行相同 |

## 5. 复跑

```bash
# 需要 Docker（自建一次性 PG17，不碰共享库与线上）
bash e2e/replay-247-migration-rollback.sh shape  - <证据目录> <端口>
bash e2e/replay-247-migration-rollback.sh full   - <证据目录> <端口>
bash e2e/replay-247-migration-rollback.sh isolated <迁移名> <证据目录> <端口>
bash e2e/replay-247-migration-rollback.sh reverse  <迁移名> <证据目录> <端口>   # 未修复基线
bash e2e/replay-247-migration-rollback.sh recovery - <证据目录> <端口>             # 整批中断+恢复演练（需在未修复提交上跑）
```

脚本通过**移动迁移文件**构造批次（Payload CLI 读的是目录），跑完自动挪回并
`git checkout -- src/migrations/index.ts`。
