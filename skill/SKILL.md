---
name: project-team
description: 跨工具项目管理控制面：三层指挥链（项目经理/能力线/执行）、看板状态机、路径租约、合入门禁。先 DSH。Use when 新建工程、开工、拆任务、租约、合入、team status、进度总览。
---

# project-team 操作手册（Phase A）

## 一句话

你只当**赞助人**；左边是角色会话树；底下是 `.team/` 看板 + 租约 + 合入队列。真相在控制面，不靠聊天维持。

## 角色

| 层级 | 角色 | 职责 |
|---|---|---|
| L0 | 赞助人（你） | 目标 / 验收；只答项目经理汇总后的问题 |
| L1 | 项目经理 | 组团队、批合入/外包、仲裁租约；**唯一**问赞助人 |
| L2 | 能力线负责人 | 一条产品能力或阶段线的交付边界 |
| L3 | 执行 | 租约内改代码；不问赞助人 |

## 初始化

```bash
node <project-team-pm>/bin/team.mjs init --gate "npm test"
# 之后产品仓内：
node .team/tools/team.mjs status
node .team/tools/team.mjs doctor
```

English: `team init --gate "npm test"` · `team status --json` · `team doctor`

## 日常命令

| 目的 | 命令 |
|---|---|
| 人读进度 | `team status` |
| ai-pet JSON | `team status --json`（契约 schemaVersion=1） |
| 组织树 / 加卡 | `team plan --seed` · `team plan --add --title X --role L3 --parent N-00x --write "src/**"` |
| 确认章程 | `team plan --confirm` |
| 路径租约 | `team lease acquire --node N-00x --write "src/**"` · `renew` · `release` |
| 合入 | `team integrate enqueue --node N-00x` → `team integrate accept` |
| 外包 stub | `team engage schema` · `team engage new --title ... --to codex` |
| 自检 | `team doctor` |
| 派单执行 | `team run`（Phase A 明确 stub；完整编排见 Phase B） |

## 硬规矩

1. 先租约，再改文件；写集重叠未仲裁前禁止并行写。
2. 默认串行；仅写集不交才并行。
3. 合入一次一个，过门禁才 accept。
4. 只有 L1 可汇总问赞助人。

## 宿主

- **先做 DSH**：见 `adapters/dsh/INSTALL.md`
- Cursor 适配本轮不做
- ai-pet 只读 `status --json`，不写看板

## 状态机（节点）

`草稿 → 就绪 → 进行中 → 待合入 → 已完成 | 阻塞 | 已取消`
