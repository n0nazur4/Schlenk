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
2. 派单：`team ticket dispatch` 写出短工作包 `.team/dsh-open/<worker>.md`。新会话的首条消息就是这份包。不要读 UNIVERSAL.md 或 SKILL.md，不要 fork，不要复制父会话转录。不要把 `.team/local/sessions/T-00x.md` 全文贴进 prompt。本适配不另造 spawn API。任期能丢掉历史时，`team router handoff --host claude` 之后只留 `.team/router-remainder.md`。若另开新会话，首条消息是 `.team/dsh-open/router-next.md`，旧 Router 停止。
3. 可选：`node .../services/manager-daemon.mjs start --cwd <产品仓>`。

## 控制面真相

永远是产品仓 `.team/` + CLI；本适配只解决「怎么开会话 / 怎么找到技能」。  
源仓：`D:/01_Projects/Active/project-team-pm`。

对话中可 `@` 引用技能 `SKILL.md`。