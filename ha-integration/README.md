# Eevee 3D 全屋智能 · Home Assistant 集成（HACS 兼容）

将你在 **繁梦空间 / Eevee** 设计好的 3D 户型与设备实体绑定一键带入 Home Assistant：

- **免写 YAML**：纯图形化配置向导（Config Flow），支持在线同步或离线 JSON 导入；
- **原生吃 `this.hass`**：免二次登录，点击 3D 设备直调 HA 原生服务（灯光开关/亮度/色温、开关、窗帘开合、空调模式/温度、门锁状态与控锁、传感器告警光效）；
- **按需渲染（`demandRender: true`）**：画面静止自动停掉 `requestAnimationFrame` 空转（**0% Idle GPU**），交互或 HA 实体变化零延迟唤醒；
- **开箱双入口**：自动在 HA 左侧栏注册 **🏡 Eevee 3D 全屋** 面板，同时自动注册 Lovelace 自定义卡片 `custom:eevee-3d-card`。

---

## 安装方式

### 方式一：HACS 自定义仓库（推荐）

1. 打开 Home Assistant → **HACS** → 右上角菜单 `⋮` → **自定义存储库**；
2. 仓库地址填入本仓库 URL，类别选择 **集成 (Integration)**，点击添加；
3. 在 HACS 中搜索并下载 **Eevee 3D 全屋智能 (繁梦空间)**；
4. 重启 Home Assistant。

### 方式二：手动复制安装

1. 将本目录下的 `custom_components/eevee_3d` 完整复制到 Home Assistant 配置目录的 `<config>/custom_components/eevee_3d`；
2. 重启 Home Assistant。

---

## 图形化配置（零 YAML）

1. 进入 Home Assistant → **设置 → 设备与服务 → 添加集成**，搜索 **Eevee 3D 全屋智能**；
2. 选择接入方式：
   - **在线同步**：填入从 Eevee「智能家居」页面复制的 **同步地址 (URL)** 与 **同步码**；
   - **离线导入**：直接粘贴从 Eevee 导出的快照 JSON（全程本地运行不依赖外网）。
3. 提交后自动完成：
   - 拉取并校验快照，写入本地受保护缓存并通过需鉴权的 `/api/eevee_3d/snapshot` 接口提供（`requires_auth = True`，未登录不可访问）；
   - 注册前端静态资源 `/eevee_3d_static/eevee-3d-card.js`；
   - 在左侧栏注册 **🏡 Eevee 3D 全屋** 面板（路由 `eevee-3d-panel`，不与 Lovelace `eevee-3d` 仪表盘冲突）。

---

## 在任意 Lovelace 仪表盘添加卡片

点击「编辑仪表盘 → 添加卡片」，搜索 **Eevee 3D 全屋智能**，或使用以下 YAML：

```yaml
type: custom:eevee-3d-card
title: Eevee 3D 全屋
project_id: your_project_id
snapshot_url: /api/eevee_3d/snapshot
demandRender: true
theme: night
wallMode: cutaway
```

---

## 一键刷新缓存服务

在 Eevee 修改户型或重新绑定设备后，点击 3D 卡片右上角 **「同步」** 按钮，或在 HA 开发者工具 / 自动化中调用服务：

```yaml
service: eevee_3d.sync_now
```

---

## 开发者构建与校验

更新 `twin-3d` 后同步内置卡片产物：

```bash
pnpm --dir twin-3d run sync:ha-card
pnpm --dir twin-3d run verify:ha-card
```

运行 Python 单元测试（纯本地 Mock，绝不连接真实 Home Assistant）：

```bash
uv run --with pytest --with pytest-asyncio pytest ha-integration/tests -v
```
