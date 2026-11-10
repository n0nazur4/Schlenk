# Cursor 薄适配安装（Phase E）

不要求 IDE 深集成。目标：在 Cursor Agent / skill 里自举 `init` → `plan` → `status`（以及 `run` / `claim`）。

## 一键

```powershell
# skill junction → %USERPROFILE%\.cursor\skills\pm（触发 /pm）
npm run install:pm
# 或仅 Cursor：
powershell -ExecutionPolicy Bypass -File D:\01_Projects\Active\project-team-pm\adapters\cursor\install-cursor.ps1

# 可选：写入产品仓 AGENTS.md 块
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host cursor --repo <产品仓> --skill pm
```

## 自举（agent 必遵）

1. 无 `.team/` → `node <pm>/bin/team.mjs init`
2. 用户给目标 → `plan "<goal>"` → 等人：`confirm`
3. `status` / `status --json`
4. 推进：`run --once` 或 `claim` → 改写集 → `submit`
5. 多会话材料：本目录 `SESSIONS.md` + `prompts/`

详见 `adapters/cursor/SKILL.md`（与仓库 `skill/SKILL.md` 同源契约，Cursor 入口）。
