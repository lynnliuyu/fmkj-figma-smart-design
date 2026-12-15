# Bilibili Toy 双首发静态互动包（离线相对路径 · 零站外引流）

本目录为 B 站 **Bilibili Toy** 专属静态互动包独立工程区，严格与主站解耦、100% 离线纯前端可玩：

- **Toy 1 · `wiring-simulator/`（《水电活线布管避坑模拟器》）**：内置 110㎡ 三室两厅互动户型，支持点击添加/拖拽强弱电底盒、实时切换「活线大弯 ↔ 横平竖直」对比管长/死弯数/参考预算、30cm 强弱电防干扰预警与避坑 S/A/B/C 成绩卡导出 PNG。
- **Toy 2 · `smart-home-3d/`（《全屋智能 3D 样板间模拟器》）**：零修改只读复用主仓 `twin-3d` 源码，构建期自动剥离主站绝对字体路径与实机接口串，搭配全屏 3D + 110㎡/180㎡ 切换 + 米家/Apple Home/HA 三生态手机实控 + 第一人称 6 幕漫游 + 4 项智能打卡任务与称号卡导出 PNG。后续 `twin-3d` 视觉升级合入主干后，直接重跑预检脚本即可同步产出最新离线包。

## 一键构建、打包与子路径预检

```bash
node bilibili-toys/scripts/verify-toys.mjs
```

脚本将依次完成：

1. 以 `base: './'` 构建两款 Toy 至 `dist/bilibili-toys/`（已由根 `.gitignore` 忽略，不污染工作区）；
2. 打包可直接上传 B 站 Toy 后台的 `.zip` 至 `.artifacts/2026-12-15/issue-672/dist-zips/`；
3. 静态红线审计（体积 `< 50 MB`、0 绝对根路径、0 `fmkj.top`/微信/二维码/ICP/`/api/`）；
4. 启动临时本地子路径服务（模拟 `/toy/wiring-simulator/` 与 `/toy/smart-home-3d/`），使用 2× Chromium 实拍 4 张截图并验证 `0 白屏 / 0 404 / 0 外链请求 / 0 consoleErrors / 0 pageErrors`。
