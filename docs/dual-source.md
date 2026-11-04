# 双源同步策略（lab ↔ project-team-pm）

| 角色 | 路径 |
|---|---|
| **真相源** | `D:/01_Projects/Active/project-team-pm`（含 `skill/`、`services/`、`adapters/`） |
| **历史副本** | `D:/01_Projects/Active/dsh/lab/skills/project-team` |

## 规则

1. 新功能、修 bug、改协议 → **只改进独立仓**。
2. lab 副本：README 顶部保留迁移指针；可选把 lab 目录改成 junction 指向 `project-team-pm/skill`（本机操作，不进强制流程）。
3. 已 init 的产品仓：运行时用 `.team/tools/team.mjs`；升级时从真相源复制（见产品 `.team/CONTROL_PLANE.md`）。
4. 不维护双向自动同步脚本，避免静默漂移被掩盖。

## 本机可选 junction

```powershell
# 备份 lab 副本后：
Rename-Item D:\01_Projects\Active\dsh\lab\skills\project-team project-team.bak
cmd /c mklink /J D:\01_Projects\Active\dsh\lab\skills\project-team D:\01_Projects\Active\project-team-pm\skill
```