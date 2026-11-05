---
name: project-team
description: 跨工具项目管理：三层指挥链、看板、路径租约、合入门禁。先 DSH。Use when 新建工程、开工、plan、status、租约、合入、命名会话。
---

# project-team 操作手册（Phase B · DSH）

你只当**赞助人**。左边是角色会话；底下是 `.team/` 状态机。

## 行为契约（agent 必遵）

1. 无 `.team/` → `team init`
2. 用户给目标 → `team plan "<goal>"` → **仅此一步等人**：`team confirm`（赞助人确认章程）
3. 按 `.team/sessions.json` / 看板标题对齐命名会话：决策者(L1)、能力线(L2)、执行(L3)
4. 推进：`team claim` → 改写集 → `team submit`（内含合入门禁）；或 `lease-*` + `integrate-*`
5. 进度：`team status`；给 ai-pet：`team status --json`
6. 问题只沿 L3→L2→L1；**只有决策者**汇总问赞助人
7. 写文件前必须有租约；重叠则停写

**禁止**让用户粘贴大段命令到聊天；agent 自己跑 CLI。

## 命令

```bash
node <pm>/bin/team.mjs init
node <pm>/bin/team.mjs plan "目标"
node <pm>/bin/team.mjs confirm
node <pm>/bin/team.mjs add --id ex-1 --title "任务" --role L3_executor --parent ws-select --write README.md
node <pm>/bin/team.mjs claim --node ex-1 --paths README.md
node <pm>/bin/team.mjs submit --node ex-1
node <pm>/bin/team.mjs status --json
node <pm>/bin/team.mjs sessions
```

## 会话命名

- 新建：`决策者` / `选型` / `需求分析` / `工期排期` / 实现向 L3
- 接管 pintu：
  ```bash
  team takeover pintu
  # 或 team plan --mode takeover --template pintu
  ```
  → `决策者` / `视觉识别` / `拼图求解` / `龙门架执行拼图` / `打分与学习`  
  写集见模板；重叠租约拒绝，不重叠可并行 claim。

## 会话：sessions.json（DSH 正式降级路径）

**探查结论：** 本机 DSH 无可靠「按标题创建子会话」API → 下列路径为默认，不是临时凑合。

1. `init`/`plan`/`add`/`run` 后自动写 `.team/sessions.json`
2. 每项含 `label` / `role` / `promptHint`
3. 自动消费 / 导出 / 同步到 `~/.dsh/project-team-sessions/`：

```bash
node <pm>/adapters/dsh/sync-sessions.mjs export --repo .
node <pm>/adapters/dsh/sync-sessions.mjs sync --repo .
node <pm>/adapters/dsh/sync-sessions.mjs status --repo .
```

4. 决策者会话读 `SESSIONS.md` / `open-hints.json` 扇出；**禁止**让用户粘贴会话说明
5. 推进可用 `team run`（claim→工作提示→submit）代替手工逐步提示

若未来出现原生子会话 API：按 `label` 创建 L1/L2/L3，仍以看板为真相；`nativeApi` 标志再翻。

## 安装

见 `adapters/dsh/INSTALL.md` · `adapters/dsh/install-dsh.ps1`
