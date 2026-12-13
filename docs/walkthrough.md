# 命令行实战 · 订单导出

[返回首页](../README.md) · [架构与数据流](architecture.md) · [执行环境](worker-validation.md)

练习的目标是拿到两份可检查的工作包。完成前两步只需要安装 [Schlenk CLI](../README.md#快速开始)，无需登录 AI 工具。第三步开始才涉及真实派工。

## 场景与分工

订单页有 10 条记录，筛选后只剩 2 条。导出文件应当只有这 2 条，字段里的逗号、引号和换行也要保留。管理员先约定页面把筛选后的订单传给 `toCsv(rows)`，再拆成两张工单。

![订单导出的两张工单从同一基线出发，分别在独立工作树开发。管理员按工单验收，运行项目检查，逐项合入本地 main。](assets/order-workflow.svg)

| 工单 | 修改范围与验收标准 |
| --- | --- |
| `csv` | `src/csv.mjs`、`test/csv.test.mjs`<br>导出的特殊字符能原样读回。 |
| `orders` | `src/orders.mjs`、`test/orders.test.mjs`<br>导出结果跟随筛选条件，空列表禁用按钮。 |

如果负责编码的工具遇到限流，管理员可以改派原工单，页面任务继续。两个模块都合入后，再下载一次文件，核对导出的订单编号。即使编码和页面测试都通过了，页面也可能把全部 10 条记录传给编码器。

## 1. 规划两张工单

下面在一个已有提交和 `package.json` 的示例项目里，预演订单导出任务。请使用尚未初始化 Schlenk 的练习仓库。前几步会在当前仓库的 `.team/` 写入目标和计划，最后的 `--dry-run` 只预演派工，不启动助手。

```powershell
slk init
slk intake --goal "导出筛选后的订单" --accept "CSV 字段能原样读回，空列表禁用导出"
slk decide feasibility --verdict do --reason "可复用现有筛选逻辑，两个模块通过 toCsv(rows) 对接"
slk scan

slk modules plan --id csv --title "CSV 编码" --deliverable "src/csv.mjs" --paths "src/csv.mjs,test/csv.test.mjs" --read "package.json"
slk modules plan --id orders --title "订单页导出" --deliverable "src/orders.mjs" --paths "src/orders.mjs,test/orders.test.mjs" --read "package.json"
slk modules list
```

运行完 `modules list`，应能看到 `csv` 和 `orders` 两个模块。它们都以 `package.json` 为阅读入口，实际允许修改的文件互不重叠。

## 2. 检查派工预演

核对分工和验收标准后再确认。这里用通用的手动模式查看派工结果，无需配置模型。

```powershell
slk confirm
slk modules dispatch --host generic --mode manual --dry-run
```

预演成功后，`dispatched` 里应有 `csv` 和 `orders` 两个模块。预演中的工单号可能重复，请按 `moduleId` 核对分工。正式派工后再用实际的 `ticketId` 跟踪进度。

- `--paths` 指定允许改动的文件或路径模式。
- `--read` 指向仓库里已有的文件，为助手提供阅读起点。
- `--deps csv` 表示依赖编码模块。如果页面必须等编码模块完成才能开工，规划页面模块时加上这个参数。未满足的依赖会出现在派工结果的 `blocked` 中。

下面是预演结果的节选。想核对具体任务，请打开每项的 `promptFile`，本例对应 `.team/dsh-open/w-csv.md` 和 `.team/dsh-open/w-orders.md`。预演返回的 `briefFile` 路径可能在预演结束后失效。正式工单和工作树要等实际派工时才创建。

```json
{
  "ok": true,
  "action": "modules.dispatch",
  "dispatched": [
    { "moduleId": "csv", "host": "generic", "mode": "manual" },
    { "moduleId": "orders", "host": "generic", "mode": "manual" }
  ]
}
```

## 3. 派给实际的编程工具

> [!IMPORTANT]
> 如果只是体验命令，到这里就可以结束。继续前，确认当前项目确实需要这两项改动，工具具备执行权限，且你接受对应的模型用量。

先用 `slk hosts` 查看可选工具，按[执行环境和并发配置](worker-validation.md)准备模型和启动命令。

```powershell
slk modules dispatch --host auto --mode auto
slk status --brief
slk inbox peek
```

查看派工返回的 `mode` 和下一步提示。`headless` 使用后台命令，`subagent` 需要主会话启动原生子助手，`manual` 则由你把工作包交给指定工具。派工有返回值并不保证助手已经开始执行。

## 4. 验收并合入

助手报告 `ready` 后，管理员检查改动和测试证据。假设正式派工时 `csv` 对应的工单是 `T-001`，核实测试结果后就可以按工单记录验收结论。请把示例编号和验收依据换成实际值。

```powershell
slk decide accept --ticket T-001 --met "已核对逗号、引号和换行的往返测试"
```

验收结论为 `reached` 后，再按模块合入。下面的命令在合入本地 `main` 前运行 `npm test`，检查失败会阻止合入。请按项目实际情况替换检查命令。推送到远端是单独的操作。

```powershell
slk git land --module csv --into main --gate "npm test"
```

对 `orders` 重复验收和合入步骤，最后按最初的筛选场景验证整个导出流程。

## 常见问题

| 现象 | 先检查什么 |
| --- | --- |
| 提示章程未确认或可行性未通过 | 核对目标，检查 `slk decide show` 和 `slk modules list`。确认方案可行后再执行 `slk confirm`。 |
| `--read` 被拒绝 | 用项目根目录下已有的相对文件路径。计划新建的文件写在 `--paths` 中。 |
| 工具遇到限流 | 用 `slk cooldowns list` 查看冷却状态。核实原进程已停止，再决定等待、继续原会话或改派。 |
| 合入返回 `not-accepted` | 检查工单是否属于当前模块，以及最近一次验收结论是否为 `reached`。 |
| 合入返回 `gate-unchecked` | 核实项目有真正可执行的检查命令，再通过 `--gate` 指定。 |
| 想回收工作树 | 先运行 `slk flasks list` 和 `slk flasks prune --dry-run`，核对未提交和未合入的成果。 |

要在另一款工具里接手管理工作，可用 `slk siphon` 生成交接材料。需要把一项独立任务交给其他工具时，见[跨工具交接](engagement.md)。
