# 宿主适配层（Host Adapters）

控制面真相永远是：**仓内 `.team/` + `team.mjs`**。  
适配层只回答：「在这个 AI 工具里，怎么开 Manager / 怎么扇出执行会话 / 怎么指向 CLI」。

| 适配 | 目录 | 最小钩子 |
|---|---|---|
| 通用 CLI-only | `generic/` | 任意能跑 Node 的 Agent：只读本 README + 调 CLI |
| Cursor | `cursor/` | `AGENTS.md` 片段 + Project/Task 派单约定 |
| Codex | `codex/` | `AGENTS.md` / skill 入口 |
| Claude Code | `claude-code/` | `CLAUDE.md` 块 + 技能提示 |
| Zcode | `zcode/` | `AGENTS.md` 块 + CLI 包装说明 |
| DSH（既有） | `dsh/` | 继续引用 `skill/`（可部署到 `~/.dsh/skills`） |

## 统一契约

1. **Adopt**：`node <本仓>/bin/team.mjs init --base <branch> --gate "<cmd>"`（在目标产品仓根目录）。
2. **Manager 开场**：读 `.team/MANAGER.md`，跑 `status` + `doctor`；可选启 `managerd start --cwd <repo>`。
3. **派单**：`dispatch --id T-00x` → 用输出的 `cwd` + `.team/local/sessions/T-00x.md` 开子会话。
4. **决策**：执行者疑问写入 `.team/DECISIONS.md`；Manager（人或会话）裁决；daemon 只排队不擅自决定。
5. **禁止**：把某一家的云端会话状态当成唯一真相；不自动 `git push`。

安装适配到产品仓（任选）：

```bash
# 把对应适配的受管块追加进产品仓（幂等需人工确认）
node adapters/_install.mjs --host cursor --repo D:/path/to/product
```
