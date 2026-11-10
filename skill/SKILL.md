---
name: pm
description: 跨工具 PM 控制面（触发 /pm）。Ticket Router、路径租约、合入门禁、外包 engage。用户说 /pm 或「接管项目」时启用。
---

# /pm 操作卡

Agent 先读本卡即可开工；完整跨宿主契约见 [UNIVERSAL.md](UNIVERSAL.md)。用户是赞助人；你按分工担任 **Router** 或 **Worker**。控制面真相在目标仓 `.team/`。

## 接手三步

1. 无 `.team/` → `team init`
2. 有状态 → `team status --json`（看 Ticket / 租约 / engage / `personQueue`）
3. 新目标 → `team plan "<goal>"` → **仅此一步等人** `team confirm`

写文件前必须有覆盖写集的有效租约；重叠则停写。Worker **禁止**直聊赞助人；需要拍板时用 `ticket report --attention`，由 Router 汇总后 `ticket ask-sponsor`。

## 最小命令表

| 意图 | 命令 |
|---|---|
| init | `team init` |
| status | `team status` / `team status --json` |
| ticket | `team ticket create` · `assign` · `report` · `list` |
| lease | `team lease-acquire --owner <id> --paths a,b` · `team lease-release --owner <id>` |
| engage | `team engage new` · `out [--live]` · `start` · `returned` · `deliver` · `in` |
| ask-sponsor | `team ticket ask-sponsor [--json]` |

```bash
node <pm>/bin/team.mjs init
node <pm>/bin/team.mjs status --json
node <pm>/bin/team.mjs ticket create --title "落地" --goal "..."
node <pm>/bin/team.mjs ticket assign --id T-001 --worker w1 --session 执行
node <pm>/bin/team.mjs lease-acquire --owner w1:T-001 --paths src/a.mjs
node <pm>/bin/team.mjs ticket report --id T-001 --kind blocked --attention "选 A 还是 B？"
node <pm>/bin/team.mjs ticket ask-sponsor --json
node <pm>/bin/team.mjs engage out --id E-001 --live
```

`<pm>` = 本仓库根（本机示例 `D:\01_Projects\Active\project-team-pm`）。

## 纪律速记

- **主路径**：Ticket Router（`create → assign → report → ask-sponsor`）；board `claim`/`submit` 可用但不双主。
- **外包**：`engage out --live` 派到外工具；交回后 `deliver` → `in`；接包方 / L3 不直聊赞助人。
- **开窗**：`sessions open` = 物化工作包，不承诺「已创建 DSH 子会话」。
- **禁止**让用户粘贴大段命令；装好 skill 后用户一句：`/pm 接管这个项目：…`

## 安装

```bash
npm run install:pm
# 或
node adapters/_install.mjs --skill pm
```

详见仓根 `README.md` · `adapters/README.md`。
