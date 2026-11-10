# DSH 安装（Phase B）

## 一键 junction

```powershell
powershell -ExecutionPolicy Bypass -File D:\01_Projects\Active\project-team-pm\adapters\dsh\install-dsh.ps1
```

等价：

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\_install.mjs --host dsh --skill pm
# 或一次装全宿主：npm run install:pm
```

期望：`%USERPROFILE%\.dsh\skills\pm` → `project-team-pm\skill`

## 会话命名与降级（正式路径）

- 契约见 skill `SKILL.md`
- CLI 在 `init`/`plan`/`add`/`run` 后写 `.team/sessions.json`
- **探查结论（Phase E）：** 本机 DSH 无「按标题创建子会话」API → 一律走 `sessions.json` 自动消费
- 导出/同步：

```powershell
node D:\01_Projects\Active\project-team-pm\adapters\dsh\sync-sessions.mjs sync --repo <产品仓>
```

产出：`.team/SESSIONS.md` + `%USERPROFILE%\.dsh\project-team-sessions\<repo>\open-hints.json`  
决策者会话读清单扇出；**勿让用户粘贴**。

## 冒烟（无粘贴）

```powershell
powershell -ExecutionPolicy Bypass -File D:\01_Projects\Active\project-team-pm\scripts\smoke-fixture.ps1
```
