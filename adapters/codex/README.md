# Codex

1. 产品仓已 `init` 且存在 `AGENTS.md` 受管块（`init` 会写；本适配块可用 `_install.mjs --host codex` 追加）。
2. Manager thread：工作目录 = 产品仓根。
3. Worker threads：工作目录 = `<repo>.team-worktrees/T-00x`。
4. CLI 包装（可选）：

```powershell
function team { node "$env:PROJECT_TEAM_PM\bin\team.mjs" @args }
# 或在产品仓： function team { node .\.team\tools\team.mjs @args }
```
