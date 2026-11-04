## project-team-pm（DSH 适配）

既有路径：把本仓 `skill/` 部署到 `%USERPROFILE%\.dsh\skills\project-team`（或 junction 到本仓 skill）。

```powershell
# 推荐：junction，改一处全局生效
cmd /c mklink /J "%USERPROFILE%\.dsh\skills\project-team" "D:\01_Projects\Active\project-team-pm\skill"
```

Manager：`subagent` 扇出；`cwd` = 任务 worktree；`link --session <id>`。其余同 PROTOCOL。
