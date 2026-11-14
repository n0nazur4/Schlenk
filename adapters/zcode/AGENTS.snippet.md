## project-team-pm（Zcode 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（Node ≥ 20；源仓 `project-team-pm`）
- **`/pm` 默认 = Router**：禁止亲自实现；`team ticket dispatch --host zcode --session "命名Worker"` 后只盯 status/ask-sponsor
- Manager / Worker 同 PROTOCOL；多会话时每任务独占 worktree cwd
- 派单后把物化的 `.team/dsh-open/<worker>.md`（或 local/sessions）作为子会话首条消息；不能开窗时明确「请新开 Worker 会话粘贴」
- 安装：`node <pm>/adapters/_install.mjs --host zcode --repo <仓> [--skill pm]`
  （`--skill pm` → `~/.zcode/skills/pm`；slash：`/pm`）
