# Schlenk

跨宿主多 Agent 协作控制面，用于在多个 AI 编程工具之间统一调度任务、隔离工作区与合入变更。需要 Node.js 20+ 与 Git。

## 安装

### 从 GitHub Releases 安装（推荐）

从 [GitHub Releases](https://github.com/n0nazur4/Schlenk/releases) 下载最新发行包 `schlenk-<版本>.tgz` 与 `SHA256SUMS.txt`，校验后全局安装并部署 `pm` 技能：

```powershell
Get-FileHash .\schlenk-0.5.1.tgz -Algorithm SHA256
npm install --global .\schlenk-0.5.1.tgz
node "$(npm root -g)/schlenk/adapters/_install.mjs" --skill pm
```

### 从源码安装

```powershell
git clone https://github.com/n0nazur4/Schlenk.git
cd Schlenk
npm run install:pm
```

默认会将 `pm` 技能链接到本机已安装的宿主目录（Codex、Cursor、Claude Code、Antigravity、Zcode、DSH）。如需只部署到指定宿主，可加上 `--host`：

```powershell
node adapters/_install.mjs --host <codex|cursor|claude-code|antigravity|zcode|dsh> --skill pm
```

## 使用方式

### 在 AI 宿主中通过技能触发（推荐）

- **Codex CLI**：输入 `$pm 接管这个项目：<目标或路径>`（桌面端使用 `@pm`）
- **Cursor / Claude Code / Antigravity / Zcode / DSH**：输入 `/pm 接管这个项目：<目标或路径>`

### 命令行操作

安装后提供 `schlenk` 与短命令 `slk`（同时保留 `team` 兼容入口）：

```bash
# 初始化项目，查看当前状态与可用宿主
slk init
slk status --brief
slk hosts

# 录入目标、规划模块并自动派发
slk intake --goal "实现核心模块" --accept "单元测试通过"
slk modules plan --title "核心模块" --deliverable "src/index.mjs" --paths "src/**" --read "src/index.mjs"
slk confirm
slk modules dispatch --mode auto --host auto

# 查看待办回调、过门禁合入主干与工作树管理
slk inbox peek
slk distill --module <id>
slk flasks list
slk flasks prune --dry-run
```

`--paths` 会作为模块写集进入工单和 Worker brief，`--read` 需指向仓库内现有文件，并用于 Atlas/AOCI 阅读上下文。宿主实际验收需在隔离测试外显式配置宿主与模型后运行，见 [Worker 验收与并发](docs/worker-validation.md)。

## 主要特性

- **隔离工作树与路径租约**：为并行任务分配独立的 `.flasks/` Git worktree，配合路径排他租约与 `.team/` 跨进程原子文件锁，避免多 Agent 并发写冲突；门禁通过并合入主干后自动回收干净工作树（可通过 `SCHLENK_FLASKS_DIR` 自定义工作树目录）。
- **跨宿主路由与额度管理**：综合宿主的命令执行能力、历史任务表现与额度窗口分配工单，支持 429 冷却熔断与主会话低余量保护；需要切换宿主继续推进时，可通过 `slk siphon` 交接上下文。
- **审批屏障与合并收件箱（`slk inbox`）**：存在待人工拍板的决策或验收事项时锁定主会话待办，后台 Worker 的回报暂存至 `.team/inbox.json` 并按工单合并，空闲时通过 `slk inbox drain` 统一消费。
- **进程看门狗与实时状态**：旁路解析主流宿主输出流，实时更新 `.team/runs/live-workers.json` 中的运行阶段、PID 与 Token 用量；当后台 Worker 异常退出或漏报时自动补写状态，避免工单长期挂起。

## 与 Spectretta 配合使用

`Schlenk` 保留 `bin/team.mjs`、`status --json` 与工单数据接口，可直接配合 [Spectretta](https://github.com/n0nazur4/Spectretta) 查看项目进度、实时 Worker 状态与会话交接。如需指定特定本地安装，可将环境变量 `TEAM_PM_CLI` 指向 `bin/team.mjs`（或用 `TEAM_PM_SRC` 指定源码目录）。

## 开发与测试

```bash
npm test
npm run smoke:run
npm run smoke:parallel
npm run smoke:engage
```

在干净的 Git 工作树通过 `npm test` 后，可执行 `npm pack --pack-destination <输出目录>` 生成发行包。更多设计细节见 [架构概览](docs/architecture.md) 与 [更新记录](CHANGELOG.md)。
