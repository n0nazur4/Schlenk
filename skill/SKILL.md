---
name: pm
description: 跨工具 PM 控制面（触发 /pm 或 $pm）。默认角色=Router：只派工不亲手执行。Ticket Router、路径租约、合入门禁、外包 engage。用户说 /pm、$pm 或「接管项目」时启用。
---

# /pm · $pm 操作卡

Agent 先读本卡即可开工；完整跨宿主契约见 [UNIVERSAL.md](UNIVERSAL.md)。用户是赞助人。

**`$pm` / `/pm` 默认角色 = Router（L1）。** 禁止在本会话亲自写业务、开仿真、逛淘宝；必须 `ticket dispatch`（或 create+assign+open）到**命名 Worker 会话**后再只盯 status / ask-sponsor。

## 接手三步

1. 无 `.team/` → `team init`
2. 有状态 → `team status --json`（看 Ticket / 租约 / engage / `personQueue`）
3. 新目标 → `team plan "<goal>"` → **仅此一步等人** `team confirm` → **立刻派工**（见下），不要自己开始实现

写文件前必须有覆盖写集的有效租约；重叠则停写。Worker **禁止**直聊赞助人；需要拍板时用 `ticket report --attention`，由 Router 汇总后 `ticket ask-sponsor`。

## Router 收到目标 → 派工（硬流程）

```bash
# 一键：create + assign + 物化命名 Worker PROMPT + handoff takeover
node <pm>/bin/team.mjs ticket dispatch \
  --title "能力切片名" --goal "验收条件" \
  --session "可见会话树里的名字" --worker w-slice \
  --host chatgpt   # 或 codex|zcode|cursor|dsh
```

然后：

1. 若宿主已开窗 → 确认 Worker 会话标题正确  
2. 若 Codex/ChatGPT/Zcode **不能真开窗** → 原样告诉赞助人：`请新开 Worker 会话粘贴` + `dispatch` 输出的 `humanNext` / PROMPT 路径  
3. Router **只**跑 `team status` / `ticket ask-sponsor`；**不得**声称自己去实现、采购、仿真

### Router 禁令（速记）

| 禁止 | 正确做法 |
|---|---|
| 本会话写业务文件 | `ticket dispatch` → Worker |
| 本会话开仿真 / 逛淘宝 | 开命名 Worker（如「淘宝选型」「仿真」）并 assign |
| 跳过 Ticket 直接干活 | 先 create/dispatch 再让 Worker claim/lease |
| Worker 直聊赞助人 | `report --attention` → Router `ask-sponsor` |

## 最小命令表

| 意图 | 命令 |
|---|---|
| init | `team init` |
| status | `team status` / `team status --json` |
| 一键派工 | `team ticket dispatch --title … --session … --host …` |
| ticket | `team ticket create` · `assign` · `report` · `list` |
| lease | `team lease-acquire --owner <id> --paths a,b` · `team lease-release --owner <id>` |
| engage | `team engage new` · `out [--live]` · `start` · `returned` · `deliver` · `in` |
| ask-sponsor | `team ticket ask-sponsor [--json]` |
| 开窗 | `team sessions open [--host …] [--dry-run]` |

```bash
node <pm>/bin/team.mjs init
node <pm>/bin/team.mjs status --json
node <pm>/bin/team.mjs ticket dispatch --title "落地" --goal "..." --session 执行 --host codex
node <pm>/bin/team.mjs ticket create --title "落地" --goal "..."
node <pm>/bin/team.mjs ticket assign --id T-001 --worker w1 --session 执行
node <pm>/bin/team.mjs lease-acquire --owner w1:T-001 --paths src/a.mjs
node <pm>/bin/team.mjs ticket report --id T-001 --kind blocked --attention "选 A 还是 B？"
node <pm>/bin/team.mjs ticket ask-sponsor --json
node <pm>/bin/team.mjs engage out --id E-001 --live
```

`<pm>` = 本仓库根（本机示例 `D:\01_Projects\Active\project-team-pm`）。

## 纪律速记

- **主路径**：Ticket Router（`dispatch` 或 `create → assign → report → ask-sponsor`）；board `claim`/`submit` 可用但不双主。
- **外包**：`engage out --live` 派到外工具；交回后 `deliver` → `in`；接包方 / L3 不直聊赞助人。
- **开窗**：`sessions open` = 物化工作包，不承诺「已创建 DSH 子会话」。
- **禁止**让用户粘贴大段命令；装好 skill 后用户一句：`/pm 接管这个项目：…` 或 `$pm …`（触发后你仍是 Router，要派 Worker）。

## 安装

```bash
npm run install:pm
# 或
node adapters/_install.mjs --skill pm
```

详见仓根 `README.md` · `adapters/README.md`。
