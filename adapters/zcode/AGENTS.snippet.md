## project-team-pm（Zcode 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（Node ≥ 20；源仓 `project-team-pm`）
- Manager / Worker 同 PROTOCOL；多会话时每任务独占 worktree cwd
- 派单后把 `.team/local/sessions/T-00x.md` 作为子会话首条消息
- 安装：`node <pm>/adapters/_install.mjs --host zcode --repo <仓> [--skill pm]`
  （`--skill pm` → `~/.zcode/skills/pm`；slash：`/pm`）
