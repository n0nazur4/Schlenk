# 宿主适配层（Host Adapters）

控制面真相：**仓内 `.team/` + `team.mjs`**。适配层只回答「在这个 AI 工具里怎么开 Manager / 扇出执行 / 找到技能」。

| 适配 | 安装入口 | 技能目录（`--skill`） |
|---|---|---|
| generic | `_install.mjs --host generic --repo <仓>` | （无，CLI-only） |
| cursor | `--host cursor --repo <仓>` / `--skill` | `~/.cursor/skills/project-team` |
| codex | `--host codex --repo <仓>` / `--skill` | `~/.codex/skills/project-team` |
| claude-code | `--host claude-code --repo <仓>`（写 `CLAUDE.md`）/ `--skill` | `~/.claude/skills/project-team` |
| zcode | `--host zcode --repo <仓>` / `--skill` | `~/.zcode/skills/project-team` |
| dsh | `--host dsh --repo <仓>` / `--skill` | `~/.dsh/skills/project-team` |

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host codex --repo D:\path\to\product --skill
```

每个宿主目录含：`README.md`（最短使用说明）+ snippet（写入产品仓）。技能本体统一为仓根 `skill/`（junction，改一处全局生效）。

## 统一契约

1. Adopt：`node <pm>/bin/team.mjs init ...`
2. Manager：读 `.team/MANAGER.md`；可选 `managerd`
3. 派单：`dispatch` → worktree cwd + sessions 简报
4. 决策：`.team/DECISIONS.md`；daemon 只排队
5. 禁止把云端会话状态当唯一真相；不自动 push

## 外包出站 / 入站（engagement）

把任务或写集切片交给**另一个宿主**（Codex / Claude Code / Zcode / Cursor / DSH）：

```powershell
# 发包方（本仓 Manager）
node .team/tools/team.mjs engage new --title "..." --to codex --from cursor --task T-001
node .team/tools/team.mjs engage out --id E-001
# 把 .team/engagements/E-001/BRIEF.md 贴给接包方；ADAPTER.md 含 --skill 安装提示

# 接包方开工 / 交回后，发包方：
node .team/tools/team.mjs engage accept --id E-001 --integrate
# 或 reject --reason "..."
```

协议与状态机：`docs/engagement.md`。演示：`node examples/demo-engage.mjs`。