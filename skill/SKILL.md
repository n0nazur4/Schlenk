---
name: project-team
description: 跨工具项目管理：Ticket Router 主路径、看板底盘、路径租约、合入门禁、外包 engage。Use when 新建工程、开工、ticket、plan、status、租约、合入、工作包物化。
---

# project-team 操作手册

先读 [跨宿主行为契约](UNIVERSAL.md)。用户是赞助人，Agent 按分工担任 Router 或 Worker。控制面真相在目标仓的 `.team/`。

## 主路径（对外只推这一条）

**Ticket Router 为主，board 为组织结构与租约底盘。**

1. 无 `.team/` → `team init`
2. 用户给目标 → `team plan "<goal>"` → **仅此一步等人**：`team confirm`
3. Router 建 Ticket、派 Worker、收 report；**只有** `ticket ask-sponsor` 汇总后问赞助人
4. board `claim`/`submit` 仍可用（旧路径），但 skill 文案不双主
5. 进度：`team status` / `team status --json`（含 `personQueue` 等人项）
6. 写文件前必须有租约；重叠则停写

**禁止** Worker/L3 直聊赞助人；**禁止**让用户粘贴大段命令。

## 外包（engage）与 ask-sponsor

| 场景 | 做什么 | 不要做什么 |
|---|---|---|
| 切片派到外工具 | `engage new` → `engage out [--live]` → 桌宠按 **host** takeover | 不另开一套看板；ai-pet 不写 `.team` |
| 接包方卡住要拍板 | 接包报告进 Ticket/`engage` 状态；**Router** 汇总后 `ticket ask-sponsor` | 接包方 / L3 **不**直聊赞助人 |
| 切片交回 | `handoff in --live` 或 `engage returned` → `engage deliver` → `engage in` | 不要只写哑巴 RETURN 就当合入完 |

`--live` 成功后：HANDOFF 含 `host` / `engageId` / `briefPath` / takeover 一行；`engagements.json` 记 `handoffFile`，与文件一致。

## 命令

```bash
node <pm>/bin/team.mjs init
node <pm>/bin/team.mjs plan "目标"
node <pm>/bin/team.mjs confirm
node <pm>/bin/team.mjs ticket create --title "落地" --goal "..."
node <pm>/bin/team.mjs ticket assign --id T-001 --worker w1 --session 执行
node <pm>/bin/team.mjs ticket report --id T-001 --kind blocked --attention "选 A 还是 B？"
node <pm>/bin/team.mjs ticket ask-sponsor --json
node <pm>/bin/team.mjs engage out --id E-001 --live
node <pm>/bin/team.mjs status --json
node <pm>/bin/team.mjs sessions open --dry-run   # 物化工作包（非真子会话）
```

## 工作包 / 物化（sessions open）

DSH **没有**稳定「按标题建子会话」CLI。`sessions open` / `run --spawn` = **物化工作包**（`.team/dsh-open` + `~/.dsh/sessions/.../project-team`）并尽量拉宿主窗口；**不承诺**「已创建 DSH 子会话」。

## 安装

见 `adapters/dsh/INSTALL.md` · `adapters/dsh/install-dsh.ps1`
