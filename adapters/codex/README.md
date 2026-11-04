# Codex 适配

## 一分钟接入

```powershell
# A) 往产品仓写入说明块
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host codex --repo <产品仓>

# B) 部署可被宿主扫描的技能（junction → 本仓 skill/）
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host codex --skill
```

技能目录：`%USERPROFILE%\.codex\skills\project-team`（新会话扫描）。也可只靠 `AGENTS.md` + CLI。

## Manager / 执行者

1. Manager：工作区 = 产品仓根；读 `.team/MANAGER.md`；`node .team/tools/team.mjs status` / `doctor`。
2. 派单：`dispatch --id T-00x` → 用输出的 cwd + `.team/local/sessions/T-00x.md` 开执行会话。
3. 可选：`node .../services/manager-daemon.mjs start --cwd <产品仓>`。

## 控制面真相

永远是产品仓 `.team/` + CLI；本适配只解决「怎么开会话 / 怎么找到技能」。  
源仓：`D:/01_Projects/Active/project-team-pm`。

CLI 别名示例：`function team { node .\.team\tools\team.mjs @args }`