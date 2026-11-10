# Cursor 适配（薄 · Phase E）

自举 `init` / `plan` / `status` / `run`，**不要求 IDE 深集成**。  
入口：`INSTALL.md` · `SKILL.md` · `install-cursor.ps1`

## 安装

```powershell
powershell -ExecutionPolicy Bypass -File D:\01_Projects\Active\project-team-pm\adapters\cursor\install-cursor.ps1

# 或：
# A) 写入产品仓 AGENTS.md 块
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host cursor --repo <产品仓>

# B) 技能 junction → %USERPROFILE%\.cursor\skills\project-team
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host cursor --skill pm
# 或：npm run install:pm
```

## 分会话材料（本目录）

| 文件 | 用途 |
|---|---|
| `SESSIONS.md` | 角色拓扑与 Cursor 对应表 |
| `prompts/manager.md` | Manager 开场（复制粘贴） |
| `prompts/executor.md` | Executor 开场骨架 |
| `prompts/integration.md` | Integration 开场 |
| `rules/project-team.mdc` | 拷到产品仓 `.cursor/rules/` |
| `AGENTS.snippet.md` | `_install` 写入 AGENTS.md 的块 |

产品仓落地副本通常在：`.team/CURSOR_SESSIONS.md`、`.team/cursor-prompts/`、`.cursor/rules/project-team.mdc`。

## Manager / 执行者

1. Manager：工作区 = 产品仓根；读 `.team/MANAGER.md`；`status` / `doctor`。
2. 派单：`dispatch --id T-00x` → 新 Agent，cwd = 任务 worktree，prompt = sessions 简报。
3. 记会话：`node .team/tools/team.mjs link T-00x --session <id>`。
4. 可选守护：`node .team/tools/managerd.mjs start --cwd <仓> --once`。

## 一键开会话（ai-pet）

```powershell
pwsh -NoProfile -File D:\01_Projects\Active\ai-pet\scripts\open-cursor-sessions.ps1 -Integration
# 同源模板：adapters/cursor/open-sessions.ps1
```

见 `SESSIONS.md` / 产品仓 `.team/CURSOR_SESSIONS.md`。