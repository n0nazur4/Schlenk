## project-team-pm（Cursor 适配）

- 控制面：`.team/` + `node .team/tools/team.mjs`（源仓 `D:/01_Projects/Active/project-team-pm`）
- Manager：顶层 Agent / Project；执行：Task，cwd = worktree，prompt = sessions 简报
- 决策：`.team/DECISIONS.md`；可选 `managerd`
- 安装：`node <pm>/adapters/_install.mjs --host cursor --repo <仓> [--skill]`
