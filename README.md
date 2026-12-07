# project-team-pm

跨工具项目管理控制面。PM 会话负责收目标、派工、验收和协调交付。Worker 在任务工作树内执行，协作状态保存在目标项目的 `.team/`。

## 开始使用

需要 Node.js 20 或更高版本。运行 `npm run install:pm` 安装技能，或运行 `node adapters/_install.mjs --host codex --skill pm` 只安装到一个宿主。

- Codex CLI 输入 `$pm 接管这个项目：<目标或路径>`。
- Codex 桌面输入框选 `@pm`，再给出目标或路径。
- Cursor、Claude、DSH 和 Zcode 输入 `/pm 接管这个项目：<目标或路径>`。

新会话读取 [PM 技能](skill/SKILL.md)。在目标项目运行 `team status --brief` 查看项目进度和待处理事项。Agent 用 `team status --brief --json` 获取同一摘要，`team status` 和 `team status --json` 提供详情。没有全局 `team` 时，使用 `node <project-team-pm 路径>/bin/team.mjs`。

## 派工执行模式

`team ticket dispatch`、`team modules dispatch`、`ticket relaunch`、`ticket reroute` 统一接受 `--mode auto|subagent|headless|manual`，默认 `auto`，默认不打开可见窗口或终端。

- **auto**：按 `subagent → headless → manual` 选择。
- **subagent**：`.team/hosts.json` 顶层 `routerHost`（或 `--router-host <id>`）指向的宿主声明 `nativeSubagent: true`，且额度可用、并发未满。只建工作树、结构化工单 JSON 与提示词文件，不启动外部进程；返回值 `subagent: { promptFile, prompt, cwd, briefFile, workerId, ticketId }` 供 Router 用原生子智能体工具启动。
- **headless**：只考虑配置了 `headless` 命令（或内置默认命令）的宿主，后台执行；启动失败按排名顺延，`headlessAttempts` 列出原因。Codex 用 `codex exec` 后台执行，不需要专用窗口。
- **manual**：没有可后台宿主时才提示人工新开会话，`humanNext` 写明降级原因。

`--dry-run` 在所有模式下都不落盘、不建工作树、不启动进程。旧开窗行为只在显式 `--spawn` 时保留；`team sessions open` 不变。配置字段 `routerHost`（默认空）与宿主 `nativeSubagent`（默认 `false`）写在 `.team/hosts.json`，旧文件自动兼容。

### 指定模型（`--model`）

`.team/hosts.json` 的 `hosts.<id>.models[]` 为每个宿主列出可选模型：`id`、`label`，可选 `provider`（额度渠道，如 `minimax-plan`、`zhipu`）、`tier`、`tags`、`context`、`inPrice`、`outPrice`；没写的字段沿用宿主默认值。

```bash
team hosts --task "修复配置脚本"          # 每个宿主的可选模型及各自额度
team ticket dispatch --title "..." --host auto --model glm-5 --dry-run
```

- 四个派工命令都接受 `--model <id>`，优先于 `--tier`，只在提供该模型的宿主里选；不指定时按难度分档在各宿主的 `models` 里挑。
- 额度按模型判断：模型带 `provider` 时用该渠道快照，耗尽的模型不会被 `--host auto` 选中。
- 后台启动把模型传给宿主 CLI：headless 模板 `{model}` 占位，或 `models[].args` 追加参数，或 `models[].headless` 覆盖整条命令。模型参数以各宿主本机 `--help` 为准：Codex、Cursor、Claude、Gemini 支持；Zcode、DSH 没有命令行模型参数；详见 [派工选择](skill/references/routing.md)。
- 派工凭证与工单记录实际模型；subagent 返回值带选中的模型，但 Router 所在宿主能否给子智能体单独绑定模型取决于该宿主（已知缺口）。

## 自动化与维护

- `team rules --json` 从 [PM 规则](skill/pm-rules.json) 读取工作流、汇报格式和聊天命名。命令无需初始化项目。
- `team --help` 查看控制面命令。宿主安装与能力见 [适配器说明](adapters/README.md)。
- [跨宿主契约](skill/UNIVERSAL.md)、[架构](docs/architecture.md)、[外部交接](docs/engagement.md) 和 [旧版控制面来源](docs/dual-source.md) 提供具体操作细节。
- `npm test` 运行测试。可用的冒烟测试见 [npm 命令](package.json)。
