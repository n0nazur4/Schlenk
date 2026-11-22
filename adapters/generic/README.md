# 通用 CLI-only 适配

## 一分钟接入

```powershell
# A) 往产品仓写入说明块
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host generic --repo <产品仓>

# B) 部署可被宿主扫描的技能（junction → 本仓 skill/）
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host generic --skill pm
# generic 无全局 skills 目录；全宿主装 skill：npm run install:pm
```

无全局技能目录；任意能跑 Node ≥ 20 的 Agent 直接调 CLI。

## Manager / 执行者

1. Manager：工作区 = 产品仓根；读 `.team/MANAGER.md`；`node .team/tools/team.mjs status` / `doctor`。
2. 派单：`team ticket dispatch` 写出短工作包 `.team/dsh-open/<worker>.md`。新会话只贴这份包，不要把简报全文放进 prompt。
3. 可选：`node .../services/manager-daemon.mjs start --cwd <产品仓>`。

## 控制面真相

永远是产品仓 `.team/` + CLI；本适配只解决「怎么开会话 / 怎么找到技能」。  
源仓：`D:/01_Projects/Active/project-team-pm`。

只安装 `AGENTS.md` 块：`--host generic --repo <仓>`。