# 外包脉络（Engagement）

跨宿主「外包」：把指定任务/写集切片派给其他 AI 工具做，再把变动接回来——脉络可追溯。

## 状态机

```text
draft ──→ out ──→ in-progress ──→ delivered ──→ accepted
  │         │            │              │
  └─ cancelled           │              └─→ rejected ──→ out（返工）
                         └─ cancelled              └─ cancelled
```

| 状态 | 含义 | 谁推进 |
|---|---|---|
| draft | 已建包，未出站 | Manager `engage out` |
| out | 已生成 brief/适配提示；租约可归接包方 | 接包方 `engage start` |
| in-progress | 接包方在写集内施工 | 接包方 `engage deliver` |
| delivered | 已交回（含 head/文件证据） | Manager `accept` / `reject` |
| accepted | 门禁过（或 dry-run/skip-gate）；任务可进待验收 | — |
| rejected | 驳回原因落盘；可再 `out` | — |
| cancelled | 终止 | — |

## 与 task / lease / CR 的关系

- **不另起真相**：`board.json.engagements` + `.team/engagements/E-***/`；公告栏「外包 / 血缘」由 CLI 渲染。
- 关联 `--task T-00x` 时：`out` 可把租约 owner 标为 `engage:<host>`；`deliver` 把任务推到 `待验收`；`accept` 后仍用原 `integrate` 流。
- 写集溢出 → 拒收；结构变更 → 另开 `cr`（`accept --cr` 只记提示）。

## 命令

```bash
node .team/tools/team.mjs engage new --title "..." --to codex --from cursor --task T-001
node .team/tools/team.mjs engage out --id E-001 [--dry-run]
node .team/tools/team.mjs engage start --id E-001 --by codex
node .team/tools/team.mjs engage deliver --id E-001 --head <sha> --files "a;b" --note "..."
node .team/tools/team.mjs engage accept --id E-001 [--dry-run] [--skip-gate] [--integrate] [--finalize]
node .team/tools/team.mjs engage reject --id E-001 --reason "..."
```

演示：`node examples/demo-engage.mjs`

## accept → integrate → finalize

```bash
# 推荐一气呵成：门禁 → 并入 team/integration → team accept
node .team/tools/team.mjs engage accept --id E-001 --integrate --finalize
# 或 config.engage.autoIntegrate = true
# dry-run：--dry-run --integrate（只记 intent，不合并）
```

血缘落盘：`.team/engagements/E-***/LINEAGE.md` + `board.json.engagements.*.lineage`。

`engage out` 会清掉该任务上的旧租约（含先前 `claim` 的 `tk:`），独占为 `engage:<host>`；接包方再用 token `claim` 可直接接手（无需 `--takeover`）。

## 出站 Launch 骨架

engage out 生成：

- LAUNCH.md — 宿主 checklist
- launch.ps1 / launch.sh — 可 dry-run 打印 cwd + BRIEF（不自动弹 GUI）

## Manager 唤醒 Hook

managerd 在 board 出现 out/delivered 时入队，并尝试：

- .team/hooks/manager-wake.ps1|.sh|.cmd，或
- config.hooks.managerWake 命令

环境变量 TEAM_WAKE_PAYLOAD = JSON。未配置则写 local/wake-last.json 记录 
o-hook-configured。**从不自动做 LLM 决策。**

