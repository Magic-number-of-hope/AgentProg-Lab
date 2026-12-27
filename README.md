# AgentProg Lab · 会议室预约对照实验台

在真实浏览器里，把**同一批会议室预约申请**交给两套执行策略并行处理，逐步对比动作决策、流程推进、故障恢复与模型请求数。业务场景是本地合成的校园会议室预约站点，不连接学校服务。

> 已完成官方执行核心网页适配版与本地控制、状态对齐改进版的真实模型同任务对照，结果与统计边界见 [真实模型测试结果](reports/真实模型测试结果.md)。旧的工单网页原型仍保留，但不再是主入口。

## 快速开始

要求：Node.js 22+、Python 3.11、Microsoft Edge（或 Playwright Chromium）。

Windows 双击 **`start-lab.cmd`** 即可，它会按需执行 `npm ci` 和 `setup:official`，然后启动服务。也可以在项目根目录直接运行：

```sh
npm ci                    # 首次安装
npm run setup:official    # 首次安装，创建 .venv-official 独立 Python 环境
npm start
```

打开 **http://127.0.0.1:4175/**，保留命令行窗口，Ctrl+C 停止。服务只监听本机。

- 备用端口：`AGENTPROG_LAB_PORT=4176 npm start`（直接 npm 启动时生效）
- 其他机器不要搬动已有 `.venv-official`，用 `AGENTPROG_SETUP_PYTHON` 指定解释器后重跑 `setup:official`
- 浏览器默认优先用本机 Edge，否则用 Playwright 的 Chromium；可用 `BROWSER_PATH` 指定可执行文件

## 项目在做什么

9 条合成申请、3 间会议室（容量与设备不同），每条规定 5 步固定流程：打开申请 → 匹配会议室 → 填写申请人 → 选择时段 → 提交预约。左侧与右侧各用一个隔离页面执行同一批申请，逐步记录事件、截图与指标。

可选的实验参数：左右策略（见下）、样本数 1/3/6/9、驱动 `offline`（规则）/ `live`（真实模型）、故障 `none` / `editor`（填写后编辑器关闭）/ `commit`（提交已写入但回执丢失）、执行顺序 `parallel` / `left` / `right`、节奏 `0/250/550/1050` ms。

| 策略 | 含义 |
|---|---|
| A | AgentProg 适配基线：官方执行核心的双模式网页适配，每步询问动作并判断进度 |
| B | 本地流程推进：由本地程序按完成条件决定下一位置 |
| C | 加入状态同步：编辑器关闭后用已记录的选择和姓名重建表单 |
| D | 加入提交核对：回执丢失时查询已保存记录，避免重复提交 |
| E | 混合执行：仅"匹配会议室"需要语义判断时交给决策器，其余由本地程序完成 |
| R | 纯关键词规则：忽略否定描述，作为额外参考，不读取标注答案 |

`offline` 使用针对示例编写的规则，**不调用模型**，不能用其结果宣称大模型效果；`live` 会向兼容 `chat/completions` 的接口发起请求。指标包括动作/控制决策次数、模型请求次数、输入/输出 Token、恢复次数、正确条数与重复提交次数；`usageKnown` 为假时 Token 统计不完整。

## 模型配置

将 `.env.example` 复制为 `.env`，填写同一配置源里的 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`。后端按 **环境变量 → 本项目 `.env` → 同级原项目 `.env`** 顺序取第一套完整配置，不拼接不同来源。

- 外部接口仅允许 HTTPS（本机 `http://127.0.0.1` 例外），地址不能带凭据、参数或占位符
- 单次请求 45 秒超时；界面上的"测试连接"是单独一次请求
- 新实验默认离线；启动 `live` 前需确认模型名称与本次请求次数上限（单轮 ≤ 100 次）
- 密钥只在后端使用，**不要提交到仓库、粘贴到网页或写进报告/PPT**
- 回放已保存的实验记录无需联网和额度

## 命令速查

| 命令 | 作用 |
|---|---|
| `npm start` | 启动实验台（4175） |
| `npm run lab:test` | 离线对照自检，用真实浏览器跑多组参数，不调用模型；会在 `.runtime/lab/` 写入新记录 |
| `npm test` | `tests/*.test.mjs` 单元与接口契约检查（本地 HTTP 替身） |
| `node --test lab/*.test.mjs` | `lab/` 自身的测试 |
| `npm run setup:official` | 创建 `.venv-official` 并安装官方核心依赖 |
| `npm run test:official` | 确定性接口替身驱动的接线检查，**无真实模型调用**，写 `reports/official-integration.json` |
| `npm run compare:official` | 真实模型同任务对照，写 `reports/official-comparison.json` |
| `npm run start:legacy` | 旧版工单网页原型（4174），见下文 |

`compare:official` 的可调上限：`OFFICIAL_COUNTS`、`OFFICIAL_REPEATS`、`OFFICIAL_MAX_CALLS`、`OFFICIAL_MAX_TOTAL_CALLS`、`OFFICIAL_TIMEOUT_MS`。上限是请求次数，不是费用估计；没有模型配置时命令直接报错，不会退回规则模式伪造结果。

## 目录结构

```
lab/            实验台主体：server(4175)、experiment(对照与计量)、engine+site(预约站点)、
                bridge+core_bridge(调用官方解释器)、gateway(模型接口)、web(界面)
official/       官方核心对照的 runner、依赖与说明
vendor/         agentprog-official 上游代码副本（含 UPSTREAM.json 与 LICENSE）
src/ + public/  旧版工单网页原型（legacy）
tests/          单元测试、旧原型对照脚本、official-comparison
reports/        正式报告与统计结果
.runtime/lab/   每轮实验独立目录：report.json + 逐步截图（gitignore 忽略）
.venv-official/ 官方核心专用 Python 环境（gitignore 忽略，勿上传）
```

上游版本固定在 `vendor/agentprog-official/UPSTREAM.json`，核对了 16 个文件，字节未修改。适配边界见 [UPSTREAM_ADAPTATION](official/UPSTREAM_ADAPTATION.md)。

## 记录与回放

每轮实验在 `.runtime/lab/<uuid>/` 保存 `report.json` 和逐步截图，服务启动时载入历史记录。界面可在"实验记录"里切换预约核对/执行日志、导出单轮 JSON 与各轮 CSV、点开大图。**保留该目录才能恢复截图回放**；删除后对应轮次只剩内存中的历史条目。

## 边界

这是官方执行方法的**受限网页适配**：使用原 `WorkflowSystem` 与 `AgentProgCore`，将 5 步模板逐条展开，用网页 DOM、短历史和固定执行工具替代移动端自由操作；不复现自然语言任务规划、全局信念状态或完整 AndroidWorld。状态恢复仅针对演示中的故障注入，不包含关闭服务后恢复内存草稿。单条样例、并行运行、固定程序与唯一合法值的机械步骤，不足以主张一般任务上的稳定加速、费用比例或准确率提升。

## 相关文档

- [演示指南](演示指南.md)：约 90 秒推荐演示流程、实验分组、模型额度与运行时说明
- [系统展示说明](系统展示说明.md)：汇报主线、指标口径、与论文的明确对照
- [official/README](official/README.md)：接线检查与真实模型对照的复核方法
- [真实模型测试结果](reports/真实模型测试结果.md)、[official-comparison.json](reports/official-comparison.json)：正式结果原始数据

### 旧版原型

`npm run start:legacy` 启动的是早期"工单网页"原型（`src/` + `public/`，端口 4174，可由 `.env` 的 `PORT` 改变）。`npm run compare`、`benchmark`、`demo:capture` 及 `reports/comparison.json`、`reports/benchmark.json`、`reports/demo-flow/` 都属于该阶段的历史记录，**不作为当前项目的性能证据**。
