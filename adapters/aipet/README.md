# ai-pet 转接桥

- `handoff.mjs`：**桥接层 only**，不 import ai-pet 产品模块、不写看板
- Live IPC = ai-pet 契约：
  - 写 `~/.handoff/cache/HANDOFF-*.md`（含 `<!-- ai-pet-handoff:{host,engageId,briefPath,takeover} -->`）
  - 追加绝对路径到 `~/.handoff/latest.txt`
  - 桌宠按 **host** 选 takeover（勿写死 cursor）
- 出站：`team engage out --live` → 成功后 engage 记 `handoffFile`
- 入站：`handoff.mjs in --live --repo <root>` → 已交回标记（`RETURNED.md` + `returnedAt`）→ 提示 `engage deliver/in`
- 进度：只读 `team status --json`（`personQueue`）

```powershell
node adapters/aipet/handoff.mjs out --brief .team/engagements/E-001/BRIEF.md --host codex --id E-001 --live
node adapters/aipet/handoff.mjs in  --id E-001 --repo . --live
```
