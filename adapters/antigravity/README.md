# Antigravity Adapter (Schlenk)

将 PM 技能安装到 Antigravity 全局技能目录（`~/.agents/skills/pm`）。`pm` / `schlenk` / `slk` 是同一入口的别名，重复部署只会留下一个 `pm`：

```powershell
node adapters/_install.mjs --host antigravity --skill pm
node adapters/_install.mjs --host antigravity --skill schlenk   # 仍安装为 pm
```

在 Antigravity 中作为 Router 运行时，建议在项目 `.team/hosts.json` 设置：

```json
{
  "routerHost": "antigravity",
  "hosts": {
    "antigravity": {
      "nativeSubagent": true
    }
  }
}
```

派工 `mode=subagent` 返回 `{ cwd, briefFile, promptFile, prompt, model }` 后，直接用 Antigravity 原生 `invoke_subagent` 启动后台 Worker。
