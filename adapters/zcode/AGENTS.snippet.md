## project-team-pm（Zcode 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（Node ≥ 20）。
- Manager / Worker 角色与 PROTOCOL 一致；Zcode 多会话时每个任务独占 worktree cwd。
- 派单后把 `.team/local/sessions/T-00x.md` 作为子会话系统提示或首条消息。
- 可选：本机跑 `manager-daemon.mjs start`，在通知板看到待 integrate / 待决项。
