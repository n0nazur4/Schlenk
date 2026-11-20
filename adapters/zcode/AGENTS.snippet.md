## project-team-pm（Zcode 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（Node ≥ 20；源仓 `project-team-pm`）
- **`/pm` 默认 = Router（长期协调者）**：禁止亲自实现、禁止回灌 diff/日志。intake → decide → modules dispatch 后只收短回写；不能开窗时明确「请新开 Worker 会话粘贴」
- Manager / Worker 同 PROTOCOL；多会话时每任务独占 worktree cwd
- 派单后把物化的 `.team/dsh-open/<worker>.md`（或 local/sessions）作为子会话首条消息；不能开窗时明确「请新开 Worker 会话粘贴」
- 安装：`node <pm>/adapters/_install.mjs --host zcode --repo <仓> [--skill pm]`
  （`--skill pm` → `~/.zcode/skills/pm`；slash：`/pm`）
