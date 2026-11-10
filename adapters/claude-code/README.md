# Claude Code 适配

## 一分钟接入

```powershell
# A) 往产品仓写入说明块
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host claude-code --repo <产品仓>

# B) 部署可被宿主扫描的技能（junction → 本仓 skill/）
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host claude-code --skill pm
# 或：npm run install:pm
```

技能目录：`%USERPROFILE%\.claude\skills\project-team`。项目说明写入 `CLAUDE.md`。

## Manager / 执行者

1. Manager：工作区 = 产品仓根；读 `.team/MANAGER.md`；`node .team/tools/team.mjs status` / `doctor`。
2. 派单：`dispatch --id T-00x` → 用输出的 cwd + `.team/local/sessions/T-00x.md` 开执行会话。
3. 可选：`node .../services/manager-daemon.mjs start --cwd <产品仓>`。

## 控制面真相

永远是产品仓 `.team/` + CLI；本适配只解决「怎么开会话 / 怎么找到技能」。  
源仓：`D:/01_Projects/Active/project-team-pm`。

对话中可 `@` 引用技能 `SKILL.md`。