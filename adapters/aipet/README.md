# ai-pet 转接桥（Phase D/E）

- `handoff.mjs`：**桥接层 only**，不 import ai-pet 产品模块、不改产品业务代码
- Live IPC = ai-pet 已有契约（`src/main/handoff.js`）：
  - 写 `~/.handoff/cache/HANDOFF-*.md`
  - 追加绝对路径到 `~/.handoff/latest.txt`
  - 桌宠 `handoff.latest()` / 转接面板消费
- 出站：`team engage out` → dry-run 默认；显式 `--live` 走文件 IPC
- 入站：`handoff.mjs in --live` 写 RETURN 标记
- 进度：只读 `team status --json`

```powershell
# dry-run（默认）
node adapters/aipet/handoff.mjs out --brief .team/engagements/E-001/BRIEF.md --host codex --id E-001 --dry-run

# live
node adapters/aipet/handoff.mjs out --brief .team/engagements/E-001/BRIEF.md --host codex --id E-001 --live
```

`ai-pet` 产品仓：**本阶段未改文件**（文件 IPC 已足够）。
