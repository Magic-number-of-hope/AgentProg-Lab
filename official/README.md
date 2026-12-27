# 同任务下比较官方核心与改进版

## 比较的是什么

A组：固定版本的原论文官方 `AgentProgCore` 和 `WorkflowSystem`，保留执行树、按步骤检索、信念状态提示、动作生成和模型进度更新。

B组：共用A组执行核心、同一任务计划、动作提示、模型、页面工具和初始工单，仅把进度更新替换为本地完成条件判断。

使用相同浏览器工单网站，独立检查全部启用项字段正确、停用项未写入、每条保存一次。因此两组可以在本任务上直接比较，不需要拿 AndroidWorld 数字与本地工单数字相除。

这里比较的是给定共同预设计划之后的执行阶段。官方移动操作接口改为浏览器DOM工具，工具生成脚本受限，未包含自然语言计划生成、移动定位模型和手机环境。适配细节见 [UPSTREAM_ADAPTATION](UPSTREAM_ADAPTATION.md)。这属于官方执行核心的网页适配，而不是完整手机基准复现。

## 安装与接线检查

在 `code` 目录执行：

```sh
npm run setup:official
npm run test:official
```

默认使用本机已建立的 `.venv-official` 独立环境。其他机器可使用 `AGENTPROG_SETUP_PYTHON` 指定解释器（至少3.11）。这一运行库依赖仅供官方核心使用，不改变原有 Node.js 服务。

`test:official` 使用确定性接口替身驱动官方核心，真实操作浏览器，**没有真实模型调用**。三规模检查可运行：

```sh
OFFICIAL_COUNTS=6,12,24 npm run test:official
```

结果写入 `reports/official-integration.json`。这个文件仅证明执行核心和浏览器接线正常，不是论文方法的模型性能成绩。

## 真实模型对照

在本机 `code/.env` 配置同一个模型的 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`，密钥不要写进报告或PPT。然后执行：

```sh
npm run compare:official
```

默认仅比较6条工单、每组1次，每组最多150次模型请求，总计最多200次。达到上限会记录为未完成，不会声称成功。正式三规模三次重复需要根据可用预算提高调用上限，例如：

```sh
OFFICIAL_COUNTS=6,12,24 OFFICIAL_REPEATS=3 OFFICIAL_MAX_CALLS=400 OFFICIAL_MAX_TOTAL_CALLS=3000 npm run compare:official
```

上限是请求次数，不是费用估计。真实费用取决于模型价格和返回Token。正式运行应先用默认小规模确认服务兼容与预算，再扩大。网页、模型和提示都保持相同，重复运行交替两组顺序。

真实结果单独写入 `reports/official-comparison.json`，与接线检查文件分开。没有模型配置时命令直接报错，不会退回规则模式伪造结果。主服务 `npm start` 仍提供原有演示，官方核心对照由此命令独立执行。

## 报告口径

- `passed`：最终独立检查通过并且执行器没有报告中断。
- `modelCalls`：实际发往模型服务的HTTP请求次数，包括返回失败的请求。
- `actionQueries` / `controlQueries`：成功记录的动作生成与进度更新查询次数。格式修复重试计入原模式。
- `inputTokens` / `outputTokens`：按模型返回的usage累加。仅当 `usageKnown` 为真才完整，否则不能当作总Token或总费用。
- `totalWallMs`：浏览器初始页面准备完毕后至执行核心子进程结束的总耗时，含运行库启动、RPC、模型请求及页面操作，不含共同的浏览器启动。两组口径一致。
- 原始 `trace` 记录查询模式、上下文输入字节、耗时和usage，便于复核。输入字节含官方提示，不能与旧规则对照只统计局部上下文的字节数混用。

真实模型已配置并完成同任务测试，结果见 [真实模型测试结果](../reports/真实模型测试结果.md)。测试前会校验接口地址；两组共用包含真实下拉选项值的DOM观察与简洁输出要求，改进组推进时同步对齐状态。
