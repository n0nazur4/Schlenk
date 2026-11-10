## project-team-pm（Claude Code 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（源仓 `D:/01_Projects/Active/project-team-pm`）
- Manager：不写业务代码；`status` / `doctor` / `dispatch` / `integrate` / `accept`
- 执行者：任务 worktree 内 `claim` → 实现 → `submit`
- 决策门：`.team/DECISIONS.md`
- 安装：`node <pm>/adapters/_install.mjs --host claude-code --repo <仓> [--skill pm]`
  （写入本文件；`--skill pm` → `~/.claude/skills/pm`；slash：`/pm`）
