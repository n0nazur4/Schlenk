# Zcode 适配

## 一分钟接入

```powershell
# A) 往产品仓写入说明块
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host zcode --repo <产品仓>

# B) 部署可被宿主扫描的技能（junction → 本仓 skill/）
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host zcode --skill pm
# 或：npm run install:pm
```

技能目录：`%USERPROFILE%\.zcode\skills\project-team`（若宿主扫描该路径）。

## Manager / 执行者

1. Manager：工作区 = 产品仓根；读 `.team/MANAGER.md`；`node .team/tools/team.mjs status` / `doctor`。
2. 派单：`team ticket dispatch` 写出 `.team/dsh-open/<worker>.md`。把该文件作为 Agent 工具的 prompt（新会话 / `executeTurn`）。已有 `.zcode/agents/pm-worker.md` 时 `subagent_type` 用 `pm-worker`。没有 worker 模型就停，先 `team decide set --zcode-worker`，不要退回 general-purpose，不要继承父模型。不要 `forkAssistant`，不要 `forkStableConversationAtMessage`。Worker 不要读 UNIVERSAL.md 或 SKILL.md，不要复制父会话转录。任期：`team router handoff --host zcode` 把 `.team/dsh-open/router-next.md` 作为 Agent 工具的 prompt（新会话 / `executeTurn`）。不要 `forkAssistant`。旧 Router 停止。不调用摘要模型。配了 Router 模型时，该模型只在继任包给下一任的一行，不热切换。
3. 可选：`node .../services/manager-daemon.mjs start --cwd <产品仓>`。

## 控制面真相

永远是产品仓 `.team/` + CLI；本适配只解决「怎么开会话 / 怎么找到技能」。  
源仓：`D:/01_Projects/Active/project-team-pm`。

多会话时每个任务独占 worktree cwd。