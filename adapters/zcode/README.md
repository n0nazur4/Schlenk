# Zcode

最小可执行钩子：

1. `_install.mjs --host zcode --repo <产品仓>` → 写入 `AGENTS.md` 块。
2. 在 Zcode 中打开产品仓；Manager 会话执行 `MANAGER.md` 开场词。
3. CLI 包装：`zcode` 终端别名 `team` → `node .team/tools/team.mjs`。

若 Zcode 支持「技能包」目录，可把本仓 `skill/` 整夹拷入其 skills 扫描路径（与 DSH 同构）。
