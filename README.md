# project-team-pm

跨工具项目管理控制面（**Phase A–F** · `0.3.1-phase-f`）。

赞助人 → 项目经理(L1) → 能力线(L2) → 执行(L3)。真相在 `.team/` 状态机；路径租约先于并行目录。

## 快速开始

```bash
node bin/team.mjs init
node bin/team.mjs plan "做一个 demo"
node bin/team.mjs confirm
node bin/team.mjs status --json
npm test
```

安装宿主适配：

```powershell
npm run install:dsh          # DSH skill junction
# Cursor 薄适配
powershell -File adapters/cursor/install-cursor.ps1
```

## 主路径

**Ticket Router 为主**（`team ticket …` / `ask-sponsor`）；board 为组织与租约底盘。外包走 `engage` + ai-pet 文件 IPC。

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
