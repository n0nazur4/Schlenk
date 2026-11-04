# Cursor

| 动作 | 怎么做 |
|---|---|
| Manager | 新 Agent / Project 线程，工作区 = 产品仓根；粘贴 `MANAGER.md` 开场 |
| 并行执行 | Cursor Task / 子 Agent：每个任务一个，cwd = worktree |
| 技能 | 可将本仓 `skill/` 拷到用户 skills，或直接引用 `bin/team.mjs` |
| 守护 | 本机终端跑 `npm run managerd -- start --cwd <repo>` |

派两个并行任务演示：见仓库根 `README.md` §演示。
