## project-team-pm（Cursor 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`
- **Manager 会话**（本 Project / 顶层 Agent）：读 `.team/MANAGER.md`，不写业务代码；用 Task / 子 Agent 扇出。
- **执行 Task**：`cwd` = dispatch 给出的 worktree；prompt = `.team/local/sessions/T-00x.md` 全文；结束后 `submit`。
- 决策写 `.team/DECISIONS.md`；可选 `managerd start --cwd <repo>` 看 `.team/local/manager-notify.md`。
- 不要把 Cursor 云端会话状态当唯一真相；不自动 push。
