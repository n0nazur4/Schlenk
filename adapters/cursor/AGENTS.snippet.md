## project-team-pm（Cursor 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（源仓 `D:/01_Projects/Active/project-team-pm`）
- **分会话**：Manager（根）/ Executor（任务 worktree）/ 可选 Integration — 见 `.team/CURSOR_SESSIONS.md` 与 `adapters/cursor/SESSIONS.md`
- Manager：顶层 Agent；执行：新 Agent，cwd = worktree，prompt = `.team/local/sessions/T-00x.md`
- 决策：`.team/DECISIONS.md`；可选 `node .team/tools/managerd.mjs start --once`
- 规则：`.cursor/rules/project-team.mdc`；技能：`~/.cursor/skills/pm`（`/pm`）→ 仓内 `skill/`
- 开场模板：`.team/cursor-prompts/`（manager / executor / integration）
- 安装：`node <pm>/adapters/_install.mjs --host cursor --repo <仓> [--skill pm]`；全宿主：`npm run install:pm`
