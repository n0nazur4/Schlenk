## project-team-pm（DSH 适配）

- 部署技能：`node <pm>/adapters/_install.mjs --host dsh --skill pm`
  → `%USERPROFILE%\.dsh\skills\pm`（junction 到独立仓 skill；slash：`/pm`）
- Manager：`subagent` 扇出；cwd = 任务 worktree；`link --session <id>`
- 勿再用 `dsh/lab/skills/project-team` 当真相源（见 `docs/dual-source.md`）
