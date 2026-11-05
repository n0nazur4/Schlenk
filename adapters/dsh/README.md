# DSH 适配

## 安装

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host dsh --skill
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host dsh --repo D:\01_Projects\Active\ai-pet
```

技能 junction：`%USERPROFILE%\.dsh\skills\project-team` → `project-team-pm/skill`

## 在 DSH 会话里

工作区 = 产品仓根（ai-pet）。读 `.team/MANAGER.md`，然后：

```powershell
node .team/tools/team.mjs status
node .team/tools/team.mjs doctor
```

派单后 subagent cwd = 任务 worktree；`link --session <id> --name "可读名"`。

## 验证（一条）

```powershell
node D:\01_Projects\Active\ai-pet\.team\tools\team.mjs status
```