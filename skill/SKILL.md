---
name: project-team
description: 跨工具项目管理：三层指挥链、看板、路径租约、合入门禁。先 DSH。Use when 新建工程、开工、plan、status、租约、合入。
---

# project-team 操作手册（Phase A）

你只当**赞助人**。左边是角色会话；底下是 `.team/` 状态机。真相不靠聊天。

## 角色

| 层级 | 角色 | 职责 |
|---|---|---|
| L0 | 赞助人 | 目标 / 验收；只答决策者汇总后的问题 |
| L1 | 决策者（项目经理） | 组团队、批合入；唯一问赞助人 |
| L2 | 能力线 | 阶段或产品能力交付边界 |
| L3 | 执行 | 租约内改代码 |

## 命令

```bash
node <pm>/bin/team.mjs init
node <pm>/bin/team.mjs plan "目标描述"
node <pm>/bin/team.mjs status
node <pm>/bin/team.mjs status --json
node <pm>/bin/team.mjs run
node <pm>/bin/team.mjs lease-acquire --owner <id> --paths a,b
node <pm>/bin/team.mjs integrate-enqueue --node <id> --gate "true"
node <pm>/bin/team.mjs integrate-run
```

English: `init` · `plan "<goal>"` · `status [--json]` · `run` (stub) · `lease-acquire` · `integrate-run`

## Agent 自举

1. 无 `.team` → `init`
2. 有目标 → `plan` → 等赞助人把 `charter.json.confirmed` 设为 `true`
3. 会话名对齐看板标题：决策者 / 选型 / 需求分析 / 工期排期
4. 写文件前租约；合入走队列 + 门禁
5. 只有决策者汇总问赞助人

## 安装

见 `adapters/dsh/INSTALL.md`。Cursor 本轮不做；ai-pet 只读 `status --json`。
