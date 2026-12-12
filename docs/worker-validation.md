# Worker 验收与并发

`npm test` 运行 `scripts/test-isolated.mjs`。该 runner 使用隔离 HOME、离线 npm 环境、空额度快照和失败即记录的宿主 CLI stub，并覆盖 `skill/tests` 与 `services`。测试通过只证明隔离回归通过。

需要真实宿主验收时，在独立项目仓库配置 `.team/hosts.json` 中对应宿主的模型、并发数和后台命令，然后显式执行派工。命令会调用所配置的真实宿主，因此只在准备好的验收环境中运行。

```powershell
node <已安装的team.mjs> modules plan --title "模块名" --deliverable "交付说明" --paths "src/**,tests/**" --read "src/index.mjs"
node <已安装的team.mjs> modules dispatch --ids m-模块名 --host <宿主> --mode headless
```

`--read` 必须是仓库内现有的普通文件。`--paths` 接受仓库相对路径和 glob，派工后写集与读取入口会进入结构化 brief，并据此生成 Atlas/AOCI 上下文。

`--max-wip N` 可为 `ticket dispatch`、`modules dispatch` 和 `fanout` 设置待验收/待审批上限。达到上限时普通派工会阻断，只有显式 `--force` 才越过该门。宿主实际并行上限由 `.team/hosts.json` 中各宿主的 `parallel` 配置控制。fanout 默认遵守 WIP 门，分片组各自保留成果，竞速组的落选分支也会保留。

Worker 提交 ready 回报后，由管理员完成 `decide accept` 和 `git land`（或 `distill`）验收。隔离测试不会启动真实宿主，也不会执行该真实验收流程。
