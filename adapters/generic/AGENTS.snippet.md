## project-team-pm（通用 CLI 适配）

本仓用 `.team/` + `node .team/tools/team.mjs` 做多会话项目管理。任意 AI Agent 只要能读 Markdown、跑 Node ≥ 20 即可。

**Manager：** 读 `.team/MANAGER.md` → `status` / `doctor` → 拆任务 / `dispatch` / 裁决 DECISIONS。  
**执行者：** 只在任务 worktree；`claim` → 写写集 → `submit`。  
**可选守护：** `node <project-team-pm>/services/manager-daemon.mjs start --cwd <本仓>`（只排队，不自动决策）。

详见控制面仓 `adapters/generic/README.md`。
