## project-team-pm（Codex 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（源仓 `D:/01_Projects/Active/project-team-pm`）
- Manager：读 `.team/MANAGER.md`；Worker：单任务 worktree，写集外禁止
- 并行：每个 dispatch 的 worktree 开独立 Codex thread；首条消息贴 `sessions/T-00x.md`
- 决策写 `.team/DECISIONS.md`
- 安装：`node <pm>/adapters/_install.mjs --host codex --repo <仓> [--skill]`
  （`--skill` → `~/.codex/skills/project-team`）
