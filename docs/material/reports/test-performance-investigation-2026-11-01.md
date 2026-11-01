# 测试资源占用调查（2026-11-01）

## 结论与范围

现有测试确实已经达到需要显式资源预算的规模。整机交互受影响的首要解释是默认并发接近全部 CPU 核心；同时发现测试生命周期清理不足、重复打包、过宽的 helper 依赖和重复文件扫描，存在不减少断言的优化空间。不能仅从测试数量判断测试过多，也不能由 CPU 满载推断硬件不足。

本轮仅调查并新增本报告，没有修改运行时代码、测试、默认配置或 CI，没有提交或推送。运行范围为 `npm test` 的 Vitest 套件，不包含 Rust 测试、Tauri 编译、真实桌面 E2E、DComp 或覆盖率收集。

## 环境与方法

- 日期：2026-11-01，Asia/Shanghai；全量测量约 22:46–22:53。
- 基线：分支 `dev`，HEAD `7675ed80d5a965a7825297329d28e17bbcb5d15c`；调查开始时工作区干净。
- 本机实测：Apple M5 Pro、15 个 CPU 核心、48 GiB 内存；Node v22.15.0、Vitest 3.2.6。
- 依次运行 4-worker forks、默认 forks、6-worker forks、6-worker threads、4-worker forks 复测，所有实验保留文件隔离，不并行启动这些实验。
- 使用 `/usr/bin/time -lp` 计时，每约 0.35 秒用 `ps` 采样测试命令及其后代进程的 CPU 与 RSS 之和。表中耗时取外层计时，包含 npm 启动；峰值是离散采样值，可能漏过短峰。
- `ps` 的 CPU 数值按 100% 约一个核心解释；它是进程统计值，不是整机瞬时利用率。RSS 求和可能重复计算共享页，不等于系统内存压力或独占物理内存。threads 池共享进程，比较 RSS 时尤其要保留这个限制。
- 测量未关闭用户后台软件。调查前虚拟化进程约 138% CPU、WindowServer 约 50% CPU，系统仍有背景负载；初始内存 free percentage 为 63%，不能据此诊断内存耗尽。截图体现当时 CPU 空闲为 0%，不能追溯每个进程的完整贡献。
- 调查过程中另有工作修改 `src/styles-shared-ui.test.ts`、`src/styles/tokens.css` 并新增当日记录，本轮未触碰这些修改。因此这些数据是同机受控参数对照，不是固定工作树、空闲机器上的严格基准。4-worker 复测用于观察波动。

原始 JSON 报告、日志、采样与测量脚本当时保存在本机 `/tmp/zpet-test-audit-20261101/`。它们可被系统清理，不是长期证据；本报告保留主要结果与重放方法。

## 规模与实测结果

389 个测试文件：`src` 333、`ops` 53、`tools` 3；其中 128 个使用 jsdom。测试源码约 137,338 行，仅作规模背景，不能用行数评价测试价值。五次全量运行均为 **389 个文件通过、5,482 个用例通过、1 个跳过，共 5,483 个用例**。

| 配置 | 完整耗时 | 采样 CPU 峰值 | 进程树采样 RSS 峰值 | user + sys CPU 时间 |
| --- | ---: | ---: | ---: | ---: |
| 默认 forks，14 workers | 25.97 s | 1352.2%（约 13.5 核） | 5.01 GiB | 282.96 s |
| forks，6 workers | 36.99 s | 871.5%（约 8.7 核） | 3.00 GiB | 254.61 s |
| threads，6 workers | 33.15 s | 783.5%（约 7.8 核） | 2.75 GiB | 234.16 s |
| forks，4 workers，首次 | 47.73 s | 592.0%（约 5.9 核） | 2.33 GiB | 224.09 s |
| forks，4 workers，复测 | 51.23 s | 659.2%（约 6.6 核） | 2.47 GiB | 240.56 s |

worker 数并不等于最大 CPU 核数，主进程、esbuild 和测试启动的子进程也消耗 CPU。默认配置本次最快，但使用了接近全部 CPU 的资源。6-worker threads 本次比默认慢约 7.2 秒，采样 CPU 峰值低约 42%，RSS 合计峰值低约 45%；这只是单次观察，不能承诺稳定加速比。4-worker 两次耗时相差约 7.3%，说明背景负载和调度波动不可忽略。

[vitest.config.ts](../../../vitest.config.ts) 只有 exclude/setup，没有显式 worker 上限。[package.json](../../../package.json) 的 `test` 为 `vitest run`。本地安装的 Vitest 3.2.6 `createForksPool` 使用 `availableParallelism() - 1` 作为 run 模式默认，因此这台 15 核机器得到 14 workers；默认池为 forks。现有配置已经排除 `.worktrees/**`、`local/**` 和框架默认排除项，没有证据表明误把外部参考库或工作树一起跑了。

4-worker 首次运行中，190/389 个文件的 JSON 测试阶段时间不超过 10 ms，25 个超过 1 s。Vitest 同时报告 transform 4.86 s、collect 24.66 s、environment 18.60 s、prepare 10.21 s；这些是并行阶段累计时间，不能直接相加当作墙钟耗时。说明轻量测试数量很多，但加载、隔离和 DOM 环境也有成本。

## 优先优化项

### 1. 为本地开发设置并发预算

建议先提供本地 4–6 workers 的入口；CI 可保留独立资源策略。对日常交互敏感时先用现有命令 `npm test -- --maxWorkers=4`，无需修改默认配置。6-worker forks 是较保守的折中；6-worker threads 本机表现更好，但正式切换还应验证其他平台和涉及子进程/原生模块的套件。

不建议直接关闭隔离或把全部测试改成并发用例。本轮已经发现跨用例生命周期问题，关闭隔离可能放大串扰。也不建议在多个 Agent 同机工作时各自无协调地启动默认全量测试；本轮没有证据证明截图当时存在多套全测重叠，这只是后续调度建议。

### 2. 修复两个最慢 DOM 套件的生命周期清理

| 文件 | 4-worker 测试阶段 | 默认 14-worker 测试阶段 |
| --- | ---: | ---: |
| `src/console/ai-settings-panel.test.ts`，104 用例 | 12.89 s | 23.61 s |
| `src/chat/pet-chat-app.test.ts`，124 用例 | 9.23 s | 10.84 s |
| `src/chat/pet-chat-connection-entry.test.ts`，39 用例 | 4.83 s | 5.48 s |

以上是 JSON 报告的文件测试阶段，不是每个文件的 CPU 时间。AI 设置文件在默认配置下接近全量尾部，是优先 profile 的对象。

- [AI 设置测试](../../../src/console/ai-settings-panel.test.ts) 有 84 处 mount 调用点，只有 9 处保存并调用 cleanup，其余 75 处丢弃返回值；101–109 行 afterEach 不统一卸载。实际 cleanup 在 [console/app.ts](../../../src/console/app.ts) 764–783 行，负责窗口 shell、事件绑定、订阅、主题、持久化错误监听等。未卸载的全局 listener 可以跨用例保留旧 root。
- [聊天测试](../../../src/chat/pet-chat-app.test.ts) 的 305–309 行只恢复 timer/global 并清空 body，不统一 dispose；有 118 处 mount 调用点、11 处 dispose。不能把两数相减当作泄漏实例数：文件中一个 pagehide 用例会顺带清理部分此前实例。
- 还发现独立的产品生命周期遗漏：[pet-chat-app.ts](../../../src/chat/pet-chat-app.ts) 2829–2853 行给 document 注册匿名 keydown capture，闭包引用 root/render/session；没有 signal，也未在 handlePageHide/dispose 解除。`root.isConnected` 只跳过处理，不解除引用。

建议统一测试 mount helper，在 afterEach 逆序卸载，并补齐 document listener 的释放；以卸载后事件不再生效的语义回归以及单文件前后时间/RSS验证。清理缺口已由代码路径确认，但本轮未实施，因此没有量化其节省。Vitest 销毁该文件的 jsdom 后通常会结束这些保留，不能描述成跨整个测试进程永久泄漏。

AI 设置文件另有 61 处 `vi.waitFor`，本地 Vitest 默认轮询间隔为 50 ms；可逐项改用确定的异步完成条件。不能简单把次数乘以 50 ms 当作全部损耗，因为条件可能首次就满足，也可能需要多次轮询。

### 3. 分离或复用资源构建测试中的重复工作

[ops/pi/build-runtime.test.mjs](../../../ops/pi/build-runtime.test.mjs) 在 beforeAll、确定性用例和两平台参数化用例中共完整构建 4 次；[build-runtime.mjs](../../../ops/pi/build-runtime.mjs) 每次执行 4 个 esbuild 入口，即成功路径共 16 次 bundle，之后还处理依赖哈希与 license。

该文件测试阶段本次为 2.74 s（4 workers）/6.27 s（默认），另外 beforeAll 构建也消耗资源。因此它确有重复工作，但不是单凭次数就能认定的最大瓶颈。保留真实独立构建和确定性检查；平台元数据/license 校验可研究复用中间产物，或形成发行集成测试层。全量提交门禁仍须覆盖这些契约，不能以默认不跑来伪称优化完成。

### 4. 收窄 helper 依赖，减少不必要的环境初始化

[console/test-helpers.ts](../../../src/console/test-helpers.ts) 第 5–6 行导入 pet-app helper 和完整 playground demo；前者又在 [pet-app/test-helpers.ts](../../../src/pet-app/test-helpers.ts) 第 10 行从应用整入口取 layout。42 个 console 测试使用这个 helper。可直接从 layout 模块取函数，将事件常量放轻量 contract，拆开基础 fixture 与完整 UI helper。依赖放大可由代码确认，collect/transform 的节省仍待验证。

128 个 jsdom 文件中，[pet-feedback-target.test.ts](../../../src/runtime/pet-feedback-target.test.ts) 只有坐标逻辑、[pet-visibility-reason.test.ts](../../../src/shell/pet-visibility-reason.test.ts) 是全 mock invoke，是改为 Node 环境的明确候选。其余文件应逐一确认依赖链，不能按文本里没出现 document 就批量移除 jsdom。

### 5. 缓存静态契约测试读取，而非删除契约

[styles.test.ts](../../../src/styles.test.ts) 509–518 行按文件缓存 AST，但每次缓存未命中都会调用 `readOtherStylesheets()`，后者递归 src 并读取全部 CSS。当前约 41 个 CSS、497 KB、26 个子目录。可以一次建立源码 Map，再复用 AST；该文件本次执行约 0.42 s，属于容易做但整体收益有限的次级优化。

普通迭代可选文件运行或用 `vitest related`/`--changed` 辅助筛选；但是大量契约测试通过 `readFile` 动态读取 CSS、Rust 或配置，这些联系未必进入模块依赖图，所以不能用增量筛选替代提交前全量门禁。本轮未看到测试递归启动 npm test、Rust 或完整 Tauri 构建，也未发现大量秒级固定 sleep。

## 重放与后续验收

```sh
npm test -- --maxWorkers=4
npm test -- --maxWorkers=6
npm test -- --pool=threads --maxWorkers=6
npm test
```

正式优化建议顺序：本地并发预算 → 两个 DOM 大套件生命周期 → helper 依赖与不必要 jsdom → 资源构建复用与 CSS 缓存。实施时保留同样的测试集合和隔离语义，固定工作树、串行重放并至少重复测量，记录耗时、进程树 CPU/RSS 和失败/跳过数。产品 listener 修复还需相应生命周期回归；提交前按仓库要求执行完整测试、build 和 docs:check。

参考：版本行为以本地 Vitest 3.2.6 安装源码及 CLI help 为直接依据。在线文档请求本轮未返回可核验内容，未用于支撑结论。

报告完成后 `npm run docs:check` 与 `git diff --check` 通过。本轮未修改应用或测试代码，没有额外运行构建。

## 调查后的用户决定（2026-11-01）

用户选择本地保留 **10 个 worker**，优先有效利用硬件并缩短测试耗时，同时治理上述无效开销。该决定替代本文调查阶段的 4–6 worker 建议；历史测量保持不变。实施范围、基线重测与验收由 **ZP-2026-0160**（`docs/tasks/done/ZP-2026-0160-test-performance-optimization.md`）承接；本轮仅建立 ready 任务，未修改默认配置或开始优化。创建任务时尚无 10-worker 实测结果；后续提交前运行的首次超时与复测通过记录见任务的“证据与当前回执”，该检查不构成固定工作树的受控性能基线。

## 实施结果（2026-11-02，ZP-2026-0160 收尾回填）

调查建议的五个方向已全部实施并验收，细节与逐项数据见任务文档；此处只记录对本文结论的修正与确认：

- **并发预算**：`vitest.config.ts` 落地本地 `min(10, availableParallelism-1)` 上限，`CI=true` 保持 Vitest runner 感知默认。实测解析：本机 15 核普通 `npm test` 恰好 10 workers、`CI=true` 14、`--maxWorkers=4` 4。10-worker 固定基线（基线提交 `5c1b67e`，3 次取中位）：real 29.99 s（27.84–33.58）、user+sys 中位 309.23 s。
- **生命周期**：两个大套件接入 mount 登记兜底释放，聊天搜索 Escape 的 document capture 监听接入 dispose/pagehide。单套件墙钟在噪声内；jsdom 层面泄漏消除是正确性修复，全量提速不因此归因。
- **重复工作**（逐项可复现，全量墙钟收益部分落在波动内）：CSS 全量重扫从最坏 ~44 次收敛为 1 次；pi 构建测试 esbuild 成功路径 16→8 次（套件中位 3.58→2.39 s）；两个纯逻辑文件脱离 jsdom；ai-settings 的 61 处 `vi.waitFor` 改任务轮转驱动（profile：63 次等待共 2.6 s，53 次各睡满 50 ms 周期；套件 14.01→12.45 s）。
- **线程池实验**：同 10 workers、同集合、交叉测量中 threads 5/5 次快于 forks 8–13%（如 30.14/30.84 vs 33.12/33.89 s），sys 时间稳定更低；但缺少 Windows 与 Linux CI 证据，按任务规则保留 forks 默认，结论仅记录。
- **测量纪律教训**：本机连续全核测试约 15 分钟后出现明显热漂移（同代码同配置从 ~28 s 漂到 ~36 s），1 分钟 load 平均值滞后且受自身历史运行影响。跨时段对比必须同条件交叉重测；本文首轮数据与实施期数据的绝对值不可直接混比。
