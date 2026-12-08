# 双仓策略（开发真相源 ↔ GitHub 发行仓）

| 角色 | 说明 |
|---|---|
| **开发真相源** | 本机 `schlenk` 主仓（含 `skill/`、`services/`、`adapters/`、`bin/`） |
| **GitHub 发行仓** | `https://github.com/akane-503/project-team-pm`（`package.json` → `repository.url`） |

## 规则

1. 新功能、修 bug、改协议 → **只改开发真相源**，经审计后再发布。
2. 发行包与 Git 标签只从**干净工作树**生成：不含项目 `.team/` 个人控制面、不含本机绝对路径示例。
3. 已 init 的产品仓：入口仍是 `.team/tools/team.mjs`。若该文件是 **legacy 看板 CLI**（含 `task`/`bulletin` 与本地 D-024/D-025），**禁止**用 `skill/scripts/team.mjs` 覆盖。应运行非破坏升级：
   ```powershell
   node <schlenk>/adapters/project-upgrade.mjs --repo <产品仓>
   # 或
   slk project-upgrade --repo <产品仓>
   ```
   升级会把旧 CLI 保存为 `team.legacy.mjs`，安装按命令族桥接的入口；**不**迁移或覆盖双看板 JSON。`status` 需 `--pm` 或 `--local`。回滚：`project-upgrade --repo <仓> --rollback`。
4. 历史 lab 技能副本仅作迁移指针；可选本机 junction 指向真相源 `skill/`，不进强制流程、不写入发行包。

## 本机可选 junction（勿写入发行物）

```powershell
# 示例：把本仓 skill 链到 DSH（目录名 pm）
cmd /c mklink /J "$env:USERPROFILE\.dsh\skills\pm" "<schlenk-repo>\skill"
```
