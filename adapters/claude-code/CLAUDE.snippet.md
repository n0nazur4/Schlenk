## project-team-pm（Claude Code 适配）

本项目使用跨工具控制面 `.team/`（project-team-pm）。

- 你若是 **Manager**：读 `.team/MANAGER.md`；`node .team/tools/team.mjs status|doctor|dispatch|integrate|accept`；不写业务代码。
- 你若是 **执行者**：只在任务 worktree；`claim` → 实现写集 → `submit`。
- 用 Claude Code 的并行会话/子 agent 时：每个任务独立 cwd = dispatch 输出路径。
- 全局/破坏性操作先写 `.team/DECISIONS.md`，禁止绕过 Manager 直接问用户选项。
