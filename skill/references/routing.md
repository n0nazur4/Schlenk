# 派工选择（routing）

`team ticket dispatch --host auto` / `team modules dispatch --host auto` 的选宿主与模型档规则。
入口：`src/host-router.mjs`；额度采样：`src/quota-history.mjs`；启动参数：`src/host-launch.mjs`。

## 决策因子

按以下顺序综合打分（不是单看单价）：

1. **能力**：工单标题/目标命中宿主 `tags`，以及模型档 `tags`。
2. **历史成绩**：`.team/host-scores.json` 里「宿主 × 任务类别」的达标率（贝叶斯平滑）。
3. **额度余量**：窗口已用比例 / 余额；耗尽（≥ `windowCutoffPercent` 或低于 `lowBalanceCny`）直接排除。
4. **重置时间**：窗口 `resetAt` / `resetsAt`（ai-pet 用复数、秒）；低余量但很快重置的宿主略加分。
5. **消耗速度**：`quota-history.json` 里最近 6 小时的首尾差，估 runway（还能撑几小时）；撑不到一轮的宿主重罚。历史不足时用快照的 `todayUsage` 估余额 runway（按今日消耗延续，偏保守）。
6. **harness**：上下文是否够、能否跑命令、能否开界面/看图、可靠性。
7. **成本**：按模型单价 × 档位系数粗估；只作扣分项，不压过能力与额度。
8. **并发负载**：本批已派数 / `parallel`，先打散到不同宿主。

全部宿主耗尽时，错误里带最早 `resetAt` 与剩余分钟（`err.retryAt` / `err.retryInMin`），不再盲派。

## 模型档

宿主可配 `models` 数组（不配则用 `model` 单档）：

```json
{
  "id": "gpt-6.1-terra", "tier": "light", "effort": "low",
  "priceFactor": 0.5, "context": 400000, "tags": ["文案", "核对"]
}
```

- `tier`：`light` / `standard` / `deep`；按工单难度取最近档（缺档时向 `standard` 回退）。
- `effort`：填进 headless 模板的 `{effort}`（如 Codex `model_reasoning_effort`）。
- `priceFactor`：相对宿主 `model` 单价的系数，只用于成本比较。
- 显式覆盖：`--tier light|standard|deep`。
- 未显式指定时按关键词与写集大小推断（`inferTier`）：版本整合/迁移/发布 → `deep`；文档/清单/核对且写集 ≤3 → `light`；其余 `standard`。

## 后台 CLI

`hosts.json` 的 `headless` 模板支持 `{model}`、`{effort}`、`{tier}`；缺值时对应的 `-m` / `model_reasoning_effort` 参数会被清掉，不会传空值。

Codex 默认模板已改为：

- `--ignore-user-config --ephemeral`：跳过用户 config 与 MCP 启动，减少后台启动噪声与等待；
- `-m {model}` + `model_reasoning_effort="{effort}"`：按档位选模型；
- `-s danger-full-access`：工作树里能写 `.git` 和产物；
- 末尾 `-`：提示词走 stdin，避免 Windows cmd 截断多行。

DSH 保持 `{prompt}` 传参（避免 stdin 卡住/弹窗），并带 `--permission-mode danger-full-access`。

## 额度历史

每次路由把 ai-pet 渠道快照按分钟采样进 `.team/quota-history.json`（滚动 7 天）。
样本不足或跨度 <5 分钟时不猜消耗速度，`burn` 为 `null`，评分保持中性。
