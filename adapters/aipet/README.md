# ai-pet 转接桥（Phase D）

- `handoff.mjs`：dry-run stub，**不改** ai-pet 产品仓代码
- 出站：把 `.team/engagements/E-xxx/BRIEF.md` 路径交给桌宠 handoff
- 入站：回传后跑 `team engage deliver` → `team engage in`
- 进度：只读 `team status --json`，不写 board

```powershell
node adapters/aipet/handoff.mjs out --brief .team/engagements/E-001/BRIEF.md --host codex --id E-001 --dry-run
```
