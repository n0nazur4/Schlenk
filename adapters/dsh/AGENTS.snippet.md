## project-team-pm（DSH 适配）

- 部署技能：`node <pm>/adapters/_install.mjs --host dsh --skill`
  → `%USERPROFILE%\.dsh\skills\project-team`（junction 到独立仓 skill）
- Manager：`subagent` 扇出；cwd = 任务 worktree；`link --session <id>`
- 勿再用 `dsh/lab/skills/project-team` 当真相源（见 `docs/dual-source.md`）
