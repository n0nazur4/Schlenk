# project-team-pm

跨工具项目管理控制面（**Phase A–F** · `0.3.1-phase-f`）。

赞助人 → 项目经理(L1) → 能力线(L2) → 执行(L3)。真相在 `.team/` 状态机；路径租约先于并行目录。

## 一句话入口（装好后）

```text
/pm 接管这个项目：<目标或仓路径>
```

装好 `pm` skill 后，对任何已接入的 AI 说上面这句即可接管，不必再粘长说明。

## 快速开始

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

期望 junction（本机示例根目录 `D:\01_Projects\Active\project-team-pm`）：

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

## ai-pet 交接

```bash
node bin/team.mjs handoff --live --to aipet --file <path>
# 写入 ~/.handoff/latest.txt；桌宠需含 Phase F handoff-external（见下方）
```

**安装版 `AI桌宠` 默认不含本分支代码。** 要看交接气泡：

```powershell
cd D:\01_Projects\Active\ai-pet
git checkout cursor/phase-f-unblock-2fd8
npm test
# 独立 user-data-dir，避开安装版单实例锁
$env:AIPET_PROOF_OUT = "...\phase-f-aipet-live-handoff.png"
$env:AIPET_DEBUG_SCRIPT = ".\scripts\proof-phase-f-handoff.js"
.\node_modules\electron\dist\electron.exe . --user-data-dir=$env:TEMP\aipet-phase-f-dev
```

或合并 [ai-pet PR #1](https://github.com/akane-503/ai-pet/pull/1) 后重装/覆盖产品包。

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

## 分支 / 备份

| 项 | 值 |
|---|---|
| 工作分支 | `cursor/phase-f-unblock-2fd8` |
| 备份 tag | `backup/pre-phase-f-20261106` |
| 归档 | `archive/v1-2026-11-05` |

## 测试 / smoke

```bash
npm test                 # skill/tests
npm run smoke:run
npm run smoke:parallel
npm run smoke:engage
npm run smoke:pintu
```
