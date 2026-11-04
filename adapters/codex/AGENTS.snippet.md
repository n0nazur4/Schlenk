## project-team-pm（Codex 适配）

Codex 会话请遵守 `.team/PROTOCOL.md`。

- Manager：先读 `.team/MANAGER.md`，只通过 `node .team/tools/team.mjs` 改控制面状态。
- Worker：只认领一个 `T-00x`；写集外文件禁止；`submit` 前工作树干净。
- 开并行：为每个 dispatch 的 worktree 开独立 Codex thread；把 `sessions/T-00x.md` 贴为第一轮输入。
- 决策：疑问追加到 `.team/DECISIONS.md`，等 Manager 写「决定」后再动。
