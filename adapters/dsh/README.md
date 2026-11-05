# DSH 适配（Phase B + E）

- 安装：`INSTALL.md` / `install-dsh.ps1`
- Skill 行为：仓库 `skill/SKILL.md`（经 junction 进 `~/.dsh/skills/project-team`）
- 会话清单：产品仓 `.team/sessions.json`（由 CLI 生成）

## 原生子会话 API（探查结论 · Phase E）

本机 DSH（`dsh` / profiles `web`·`headless`·`dsh-tui`）**没有**可用的「按标题创建 L1/L2/L3 子会话」CLI/API。

因此 **默认降级路径是正式路径**：`sessions.json` 自动消费。

## 自动消费

```powershell
# 从看板重写 sessions.json + .team/SESSIONS.md
node adapters/dsh/sync-sessions.mjs export --repo <产品仓>

# 同步到 %USERPROFILE%\.dsh\project-team-sessions\<repo>\
#   sessions.json / SESSIONS.md / open-hints.json
node adapters/dsh/sync-sessions.mjs sync --repo <产品仓>

# 只读状态
node adapters/dsh/sync-sessions.mjs status --repo <产品仓>
```

`open-hints.json` 含 `nativeApi: false` 与每会话 `title` + `firstMessage`（= promptHint），供决策者会话或外部启动器扇出，**不要求用户粘贴**。

Skill 契约见 `skill/SKILL.md`「降级：sessions.json」。
