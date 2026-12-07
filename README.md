# project-team-pm

跨工具项目管理 CLI 和 `pm` 技能。需要 Node.js 20 或更新版本。

跨工具项目管理控制面。PM 会话负责收目标、派工、验收和协调交付。Worker 在任务工作树内执行，协作状态保存在目标项目的 `.team/`。

## 开始使用

需要 Node.js 20 或更高版本。运行 `npm run install:pm` 安装技能，或运行 `node adapters/_install.mjs --host codex --skill pm` 只安装到一个宿主。

- Codex CLI 输入 `$pm 接管这个项目：<目标或路径>`。
- Codex 桌面输入框选 `@pm`，再给出目标或路径。
- Cursor、Claude、DSH 和 Zcode 输入 `/pm 接管这个项目：<目标或路径>`。

新会话读取 [PM 技能](skill/SKILL.md)。在目标项目运行 `team status --brief` 查看项目进度和待处理事项。Agent 用 `team status --brief --json` 获取同一摘要，`team status` 和 `team status --json` 提供详情。没有全局 `team` 时，使用 `node <project-team-pm 路径>/bin/team.mjs`。

## 安装发行包

从 [GitHub Releases](https://github.com/akane-503/project-team-pm/releases) 下载 `project-team-pm-0.3.1.tgz` 和 `SHA256SUMS.txt`。核对校验值后安装。

```powershell
Get-FileHash .\project-team-pm-0.3.1.tgz -Algorithm SHA256
npm install --global .\project-team-pm-0.3.1.tgz
$pmRoot = Join-Path (npm root --global) 'project-team-pm'
node (Join-Path $pmRoot 'adapters/_install.mjs') --host codex --skill pm
```

其他宿主可将 `codex` 改成 `cursor`、`dsh`、`claude-code` 或 `zcode`。如果目标 `pm` 已经是普通目录，先备份，再运行技能安装命令。按项目使用 CLI 时，从该项目目录运行以下命令。

```bash
team init
team plan "做一个 demo"
team confirm
team status --json
```

## 派工执行模式

`team ticket dispatch`、`team modules dispatch`、`ticket relaunch`、`ticket reroute` 统一接受 `--mode auto|subagent|headless|manual`，默认 `auto`，默认不打开可见窗口或终端。

- **auto**：按 `subagent → headless → manual` 选择。
- **subagent**：`.team/hosts.json` 顶层 `routerHost`（或 `--router-host <id>`）指向的宿主声明 `nativeSubagent: true`，且额度可用、并发未满。只建工作树、结构化工单 JSON 与提示词文件，不启动外部进程；返回值 `subagent: { promptFile, prompt, cwd, briefFile, workerId, ticketId }` 供 Router 用原生子智能体工具启动。
- **headless**：只考虑配置了 `headless` 命令（或内置默认命令）的宿主，后台执行；启动失败按排名顺延，`headlessAttempts` 列出原因。Codex 用 `codex exec` 后台执行，不需要专用窗口。
- **manual**：没有可后台宿主时才提示人工新开会话，`humanNext` 写明降级原因。

`--dry-run` 在所有模式下都不落盘、不建工作树、不启动进程。旧开窗行为只在显式 `--spawn` 时保留；`team sessions open` 不变。配置字段 `routerHost`（默认空）与宿主 `nativeSubagent`（默认 `false`）写在 `.team/hosts.json`，旧文件自动兼容。

### 指定模型（`--model`）

`.team/hosts.json` 的 `hosts.<id>.models[]` 为每个宿主列出可选模型：`id`、`label`，可选 `provider`（额度渠道，如 `minimax-plan`、`zhipu`）、`tier`、`tags`、`context`、`inPrice`、`outPrice`；没写的字段沿用宿主默认值。

```bash
team hosts --task "修复配置脚本"          # 每个宿主的可选模型及各自额度
team ticket dispatch --title "..." --host auto --model glm-5 --dry-run
```

- 四个派工命令都接受 `--model <id>`，优先于 `--tier`，只在提供该模型的宿主里选；不指定时按难度分档在各宿主的 `models` 里挑。
- 额度按模型判断：模型带 `provider` 时用该渠道快照，耗尽的模型不会被 `--host auto` 选中。
- 后台启动把模型传给宿主 CLI：headless 模板 `{model}` 占位，或 `models[].args` 追加参数，或 `models[].headless` 覆盖整条命令。模型参数以各宿主本机 `--help` 为准：Codex、Cursor、Claude、Gemini 支持；Zcode、DSH 没有命令行模型参数；详见 [派工选择](skill/references/routing.md)。
- 派工凭证与工单记录实际模型；subagent 返回值带选中的模型，但 Router 所在宿主能否给子智能体单独绑定模型取决于该宿主（已知缺口）。

## 自动化与维护

技能安装器会把所选宿主的 `pm` 技能目录链接到当前安装的 `skill/`。

| 宿主 | skills 路径 |
|---|---|
| Cursor Agent Skills | `~/.cursor/skills/pm` → 仓内 `skill/` |
| Codex | `~/.codex/skills/pm` |
| DSH | `~/.dsh/skills/pm` |
| Claude Code | `~/.claude/skills/pm` |
| Zcode | `~/.zcode/skills/pm` |
| 通用 | 把仓内 `skill/` 目录 junction/symlink 到该工具的 skills 路径，文件夹名用 `pm` |

旧入口仍可用：

```powershell
npm run install:dsh          # DSH skill junction
powershell -File adapters/cursor/install-cursor.ps1
```

## 主路径

**Ticket Router 为主**（`$pm`/`/pm` 默认 Router；`team ticket dispatch` 一键 create+assign+物化 Worker；`ask-sponsor`）；board 为组织与租约底盘。外包走 `engage` + ai-pet 文件 IPC。Router 禁止亲自实现。

## Phase F：工作包 / 物化（非「真子会话」）

DSH **没有**「按标题创建子会话」CLI。`sessions open` = 物化工作包 + 尽量拉宿主窗口。

```powershell
node bin/team.mjs sessions open --host both          # 物化 packs + 拉 DSH/WT/Cursor
node bin/team.mjs sessions open --dry-run            # 只物化
node bin/team.mjs run --once --spawn --host dsh      # claim 后按节点开窗
# DSH 路径：$env:TEAM_DSH_EXE = 'C:\path\to\DSH NEXT.exe'
# 测试 / CI：$env:TEAM_OPEN_DRY=1
```

细节：`adapters/dsh/README.md` · `skill/SKILL.md`

## ToolPerch（ai-pet）对接

PM 可单独运行。启用 ToolPerch 的 PM 对接时，请将 `TEAM_PM_CLI` 设为已安装的 `bin/team.mjs` 绝对路径，并从已设置此环境变量的环境启动 ToolPerch。Windows 默认全局 npm 目录安装通常可自动识别。

```powershell
$pmRoot = Join-Path (npm root --global) 'project-team-pm'
$env:TEAM_PM_CLI = Join-Path $pmRoot 'bin/team.mjs'
```

项目状态接口是 `team status --json` 和 `team ticket list`。交接桥可将交接包写给桌宠。

```bash
node bin/team.mjs handoff --live --to aipet --file <path>
# 写入 ~/.handoff/latest.txt；桌宠需含 Phase F handoff-external（见下方）
```

## 布局

```text
src/                   board / lease / gate / status-json / engage / run-loop / spawn-hosts
bin/team.mjs           → skill/scripts/team.mjs
skill/                 DSH skill + 测试
adapters/dsh/          install · sync-sessions · open-sessions
adapters/cursor/       薄 INSTALL/SKILL
adapters/aipet/        handoff --live
scripts/               smoke:*
```

## 生成发行包

从干净的 Git 工作树运行 `npm test`，再运行 `npm pack --pack-destination <输出目录>`，为生成的 tarball 记录 SHA256。旧版归档在 `archive/v1-2026-11-05`。

## 测试 / smoke

```bash
npm test                 # skill/tests
npm run smoke:run
npm run smoke:parallel
npm run smoke:engage
npm run smoke:pintu
```

- `team rules --json` 从 [PM 规则](skill/pm-rules.json) 读取工作流、汇报格式和聊天命名。命令无需初始化项目。
- `team --help` 查看控制面命令。宿主安装与能力见 [适配器说明](adapters/README.md)。
- [跨宿主契约](skill/UNIVERSAL.md)、[架构](docs/architecture.md)、[外部交接](docs/engagement.md) 和 [旧版控制面来源](docs/dual-source.md) 提供具体操作细节。
- `npm test` 运行测试。可用的冒烟测试见 [npm 命令](package.json)。
