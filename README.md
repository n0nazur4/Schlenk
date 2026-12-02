# project-team-pm

跨工具项目管理 CLI 和 `pm` 技能。需要 Node.js 20 或更新版本。

赞助人 → 项目经理(L1) → 能力线(L2) → 执行(L3)。真相在 `.team/` 状态机；路径租约先于并行目录。

## 一句话入口（装好后）

```text
/pm 接管这个项目：<目标或仓路径>
```

装好 `pm` skill 后，对任何已接入的 AI 说上面这句即可接管，不必再粘长说明。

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

## 源码开发

```bash
npm run install:pm           # 把 skill/ 链到 Cursor / Codex / DSH / Claude / Zcode 的 skills 目录（名 pm）
node bin/team.mjs init
node bin/team.mjs plan "做一个 demo"
node bin/team.mjs confirm
node bin/team.mjs status --json
npm test
```

### 安装 pm skill

```bash
npm run install:pm
# 等价
node adapters/_install.mjs --skill pm
# 单宿主
node adapters/_install.mjs --host cursor --skill pm
```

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

从干净的 Git 工作树运行 `npm test`，再运行 `npm pack --pack-destination <输出目录>`，为生成的 tarball 记录 SHA256。
| 归档 | `archive/v1-2026-11-05` |

## 测试 / smoke

```bash
npm test                 # skill/tests
npm run smoke:run
npm run smoke:parallel
npm run smoke:engage
npm run smoke:pintu
```
