# DSH 适配（Phase B + E + F）

- 安装：`INSTALL.md` / `install-dsh.ps1`
- Skill 行为：仓库 `skill/SKILL.md`（name `pm` / `/pm`；经 junction 进 `~/.dsh/skills/pm`）
- 会话清单：产品仓 `.team/sessions.json`（由 CLI 生成）

## 原生子会话 API（探查结论 · Phase E）

本机 DSH（`dsh` / profiles `web`·`headless`·`dsh-tui`）**没有**可用的「按标题创建 L1/L2/L3 子会话」CLI/API。  
`dsh-experimental-session-titles-bundle` 只对**已运行会话**在用户消息后自动刷新标题，不能从 CLI 按名开窗。

因此 Phase F **真开路径** = materialize 命名包 + 拉起宿主窗口（见下）。

## 自动消费（清单）

```powershell
node adapters/dsh/sync-sessions.mjs export --repo <产品仓>
node adapters/dsh/sync-sessions.mjs sync --repo <产品仓>
node adapters/dsh/sync-sessions.mjs status --repo <产品仓>
```

## 真开 / 命名会话（Phase F）

```powershell
# CLI
team sessions open --host both          # 写 packs + 拉 DSH/Cursor/WT
team sessions open --dry-run            # 只物化，不拉进程
team run --once --spawn --host dsh      # claim 后按节点真开窗

# 或直接
node adapters/dsh/open-sessions.mjs --repo <产品仓> --host both
```

产出：

| 路径 | 用途 |
|---|---|
| `.team/dsh-open/<id>.md` | 会话开场短工作包。不要读 UNIVERSAL.md 或 SKILL.md，不要 fork，不要复制父会话转录。不另造 spawn API。Router 任期的继任包是 `.team/dsh-open/router-next.md`；能丢掉历史时留下 `.team/router-remainder.md` |
| `.team/cursor-sessions/<id>.code-workspace` | Cursor `window.title` |
| `.team/opened-sessions.json` | 打开登记 |
| `~/.dsh/sessions/<wsKey>/project-team/<id>/title.txt` | 标题钉扎（对齐 sessions 目录） |
| Windows Terminal tabs / DSH NEXT / Cursor `-n` | 真窗口 |

Skill 契约见 `skill/SKILL.md`。
