# Schlenk（施兰克多 Agent 控制面）

跨 Harness 多智能体协作控制面（原 `project-team-pm`）。需要 Node.js 20 或更新版本。

> **化学意象**：像合成化学实验室里的 **Schlenk Line（施兰克双排管）** 一样——一根控制总管同时挂载多个独立的**反应瓶工作树（`.flasks/`）**，通过**惰性气体保护（路径排他租约 `lease`）**让异构宿主（Codex、Cursor、Claude Code、Antigravity、Zcode、DSH）并行编码而绝不串气污染；按各渠道余量与配速比循环榨取算力，满液自动**虹吸换届（`siphon` / `router handoff`）**，反应完成过门禁**精馏合入（`distill` / `git land`）**并自动抽真空回收反应瓶。

---

## 快速开始

CLI 同时提供 **`schlenk`**、短命令 **`slk`**，并 100% 向后兼容 **`team`**（无缝对接 **ToolPerch**）：

```powershell
# 安装技能到全部已知宿主（Cursor / Codex / Claude / Antigravity / Zcode / DSH）
npm run install:pm
# 或仅安装到 Antigravity
node adapters/_install.mjs --host antigravity --skill pm
```

- Codex CLI 输入 `$pm 接管这个项目：<目标或路径>`；桌面选 `@pm`。
- Antigravity、Cursor、Claude、DSH、Zcode 输入 `/pm 接管这个项目：<目标或路径>`。

```bash
slk init
slk intake --goal "做一个 demo" --accept "单测全绿"
slk decide feasibility --verdict do --reason "范围清晰"
slk scan
slk modules plan --title "核心模块" --deliverable "src/index.mjs"
slk confirm
slk modules dispatch --mode auto --host auto
```

---

## v0.4 核心特性

### 1. 集中式反应瓶（`.flasks`）与自动抽真空 GC
- 所有项目的工作树不再作为 `<repo>.wt` 或 `<repo>.team-worktrees` 散落在活跃项目同级目录：
  - `Active\` 下的项目默认统一收纳到上层 `.flasks/<项目名>/<反应瓶ID>`（可通过 `SCHLENK_FLASKS_DIR` 覆盖）；
  - 自动溯源主仓 `--git-common-dir`，在反应瓶内误跑派工也不会套娃；
  - 中文模块名自动映射为纯 ASCII 分支与目录名，彻底告别八进制转义乱码。
- **自动回收与存量清理**：
  - `slk distill --module <id>`（同 `team git land`）直接在已挂载的反应瓶内跑门禁，合入主干后自动卸载干净工作树并释放路径租约；
  - `slk flasks list` 查看所有挂载反应瓶（含历史 `.wt` / `.team-worktrees`）；
  - `slk flasks prune [--dry-run]` 安全清理已合入且无脏改动的历史工作树。

### 2. 防冲刷审批屏障与合并回调收件箱（`slk inbox`）
- 当存在待赞助人拍板的事项（`plan-confirm` / `decision-escalation` / `accept-gap`）时，自动激活**审批屏障（Pending-Ask Barrier）**：
  - 待拍板事项置顶锁定，后台子 Agent 陆续发回的完工报告静默缓冲至 `.team/inbox.json`（同一工单多次状态原位合并），绝不冲走主会话里的审批问题；
  - `slk inbox peek` 查看屏障与缓冲摘要，`slk inbox drain` 在解除屏障或空闲时单批合并消费。

### 3. 进程级看门狗（Watchdog）与实时心跳流（`live-workers.json`）
- 后台监管器旁路嗅探宿主输出流（兼容 Codex JSONL、Claude `stream-json` 与通用文本），实时更新 `.team/runs/live-workers.json`（阶段 `phase`、当前动作 `lastAction`、Token 消耗与 PID），毫秒级存活探测替代慢速全进程扫描。
- 若 Worker 崩溃或漏跑 `ticket report` 即退出，看门狗自动补写 `failed` / `blocked` 兜底报告（命中 `403`/限额自动标记待改派），消灭永久挂起的僵尸单。

### 4. 三维路由硬门禁（Model × Harness × 时序配速）
- **硬能力一票否决**：带测试/运行验证需求的任务自动剔除 `canRun: false` 的纯编辑宿主；
- **管理员保底水位**：`routerHost` 窗口余量 $\le 15\%$ 时停止外派普通 Worker，保护管理员会话不断粮；
- **临期额度套利**：距离窗口重置 $\le 60$ 分钟且余量充裕时自动拉高优先级优先榨干。

---

## ToolPerch（ai-pet）兼容对接

`Schlenk` 完整保留 `bin/team.mjs`、`skill/scripts/team.mjs`、`src/board.mjs`、`team status --json` 与 `team ticket list` 契约，可随时通过 `TEAM_PM_CLI` / `TEAM_PM_SRC` 或目录 Junction 无缝切换。

## 已有产品仓双 CLI 升级

官方 `_install --repo` **只**改写 AGENTS 说明块，不会刷新 `.team/tools`。若产品仓仍使用 legacy `task`/`bulletin` CLI（含本地 D-024/D-025），运行：

```powershell
slk project-upgrade --repo <产品仓>
# status 需显式：node .team/tools/team.mjs status --pm|--local
# 回滚：slk project-upgrade --repo <产品仓> --rollback
```

**禁止**把 `skill/scripts/team.mjs` 覆盖到 `.team/tools/team.mjs`。

## 安装发行包

从 [GitHub Releases](https://github.com/akane-503/project-team-pm/releases) 下载 `schlenk-0.5.1.tgz` 和 `SHA256SUMS.txt`。核对校验值后安装。

```powershell
Get-FileHash .\schlenk-0.5.1.tgz -Algorithm SHA256
npm install --global .\schlenk-0.5.1.tgz
node "$(npm root -g)/schlenk/adapters/_install.mjs" --host <codex|cursor|dsh|claude-code|zcode|antigravity> --skill pm
```

安装后可用 `schlenk` / `slk` / `team`。ToolPerch 可将 `TEAM_PM_CLI` 指向已安装的 `bin/team.mjs`。

## 生成发行包

从干净的 Git 工作树运行 `npm test`，再运行 `npm pack --pack-destination <输出目录>`，为生成的 tarball 记录 SHA256。发行仓址见 `package.json` → `repository.url`（`akane-503/project-team-pm`）。包保持 `private: true`，只通过 GitHub Release 分发，不执行 npm registry publish。

## 测试与冒烟验证

```bash
npm test
npm run smoke:run
npm run smoke:parallel
npm run smoke:engage
```
