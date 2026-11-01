ID: ZP-2026-0160
Kind: maintenance
Priority: P1
Title: 测试性能优化与本地 10 worker 并发预算
Owner: qzq
Created: 2026-11-01
Updated: 2026-11-01
Scope: vitest, test-lifecycle, test-helpers, pi-resource-tests, css-contract-tests
Source: 用户确认本地保留 10 个 worker，要求消除无效开销并形成可执行任务
Depends-On: 无前置任务；以实施时工作树及测试集合重新建立基线
Related: docs/material/reports/test-performance-investigation-2026-11-01.md

# 测试性能优化与本地 10 worker 并发预算

## 当前交接摘要

2026-11-01：调查已完成，用户明确选择本地 **10 个 worker**，希望有效利用硬件、尽快跑完测试，同时消除重复工作。本任务范围、顺序和验收已明确，置于 ready。本轮交付为任务文档与索引，尚未实施代码、测试或配置修改。

用户决定替代调查阶段的本地 4–6 worker 建议，无需再次确认该取舍。调查阶段仅测过默认 14-worker forks、4/6-worker forks 和 6-worker threads；后续 10-worker 提交检查见文末回执。**固定工作树的 10-worker 性能基线与优化收益尚未建立**，不能套用已有数据承诺耗时。下一步先执行 A，再按 B → C → D 推进，E 汇总验收。

## 目标与边界

1. 在当前 15 核开发机上，让普通 `npm test` 默认最多同时运行 10 个 worker，保留手动 CLI 覆盖；兼顾其他低核数宿主，避免自动启动超过其可用能力的 worker。10 是 worker 并发上限，不是整棵进程树或 CPU 核数的硬限制。
2. 优先减少完整运行耗时、累计 CPU 时间和无效分配，保留测试集合、文件隔离和关键集成契约。CPU 峰值下降本身不是提速验收。
3. 修复测试用例之间的实例保留，并补齐调查发现的聊天 document listener 生命周期遗漏。
4. 本轮不升级 Vitest/Node、不换 DOM 模拟器、不大规模重构 UI、不调整 Rust/DComp 测试策略；不以新增 skip、删断言、关闭隔离、延长超时或让默认全测漏跑发行契约来获得数字提升。
5. CI 资源策略保持现有语义；本地上限不得意外让较小 CI runner 过度并发。线程池切换属于同并发下的后续实验，不能直接认定 threads 必然更好。

## 当前事实与入口

完整方法、历史数据和局限见[调查报告](../../material/reports/test-performance-investigation-2026-11-01.md)。调查时基线 HEAD 为 `7675ed80d5a965a7825297329d28e17bbcb5d15c`，Node v22.15.0 / Vitest 3.2.6；389 个文件、5,482 个通过用例、1 个跳过，其中 128 个文件使用 jsdom。数量是历史基线，不应阻止其他任务正常新增测试。

| 领域 | 入口 | 已确认事实 / 待测事项 |
| --- | --- | --- |
| 并发配置 | `vitest.config.ts`、`package.json` | 当前未设 worker 上限；15 核机器默认 forks 启动 14 workers；10-worker 尚无受控基线，提交检查见文末 |
| AI 设置大套件 | `src/console/ai-settings-panel.test.ts`、`src/console/app.ts` | afterEach 未统一调用 mount 返回的 cleanup；有全局 listener、订阅等保留路径 |
| 聊天大套件 | `src/chat/pet-chat-app.test.ts`、`src/chat/pet-chat-app.ts` | afterEach 未统一 dispose；搜索 Escape 的 document keydown capture 在 dispose/pagehide 后未移除 |
| 测试导入链 | `src/console/test-helpers.ts`、`src/pet-app/test-helpers.ts` | 基础 fixture 间接引入完整 app/demo；42 个 console 文件使用共享 helper |
| jsdom 候选 | `src/runtime/pet-feedback-target.test.ts`、`src/shell/pet-visibility-reason.test.ts` | 分别为坐标逻辑与 mock invoke，可逐文件验证 Node 环境 |
| 资源打包测试 | `ops/pi/build-runtime.test.mjs`、`ops/pi/build-runtime.mjs` | 成功路径 4 次完整构建 / 16 次 esbuild；含确定性和两平台分发契约 |
| CSS 契约测试 | `src/styles.test.ts`、`src/styles-contract-test-helper.ts` | AST 缓存未覆盖原始文件扫描/读取，存在重复 I/O |

调查时默认全量约 26 s；4-worker 约 48–51 s、6-worker forks 约 37 s、6-worker threads 约 33 s。这些有背景负载和并行工作树变更，仅作选项线索；实施必须重新固定基线。

## 分步交付

### A. 固定 10-worker 基线并落地本地默认值

- [ ] 保存实施基线提交号、dirty diff/相关文件哈希、测试清单、Node/Vitest 版本、机器核数、后台负载和缓存条件；暂停其他全量测试/构建的重叠测量，不擅自关闭用户后台应用。
- [ ] 在未做结构优化的相同代码上，执行至少 3 次 `npm test -- --maxWorkers=10`（forks、隔离开启）并记录中位数及范围，作为后续的主要比较基线。必要的预热不混入采样。
- [ ] 在现有 `vitest.config.ts` 中明确本地上限，使当前 15 核机器的普通 `npm test` 使用 10 workers；小核数宿主按可用并行能力收敛，保留 `--maxWorkers` 覆盖且不引发 min/max 冲突。不另建一套并行测试入口或配置体系。
- [ ] 核对本地、CI 环境及显式 CLI 覆盖的实际解析结果；CI 默认维持既有 runner 感知行为，10-worker 本地规则不外溢为 CI 固定 10。
- [ ] 将已实施的命令和本地资源约定更新到现有开发说明；如调整 Agent 全测调度，仅要求同机协调，避免多个全量门禁互相争用。

### B. 完整释放 UI 测试实例与聊天监听

- [ ] 为两个大套件建立最小的测试 mount/cleanup 登记机制，保留原 mount 返回接口，覆盖直接挂载、参数化用例、多实例、提前卸载和断言失败；afterEach 逆序释放所有本用例实例，再恢复 timers/globals。已手动卸载的实例不得重复执行有副作用的清理。
- [ ] 收尾处理必要的异步持久化 flush、订阅与定时器；不靠 `document.body.replaceChildren()` 或某个 pagehide 测试偶然清理其他用例，不能用无界等待掩盖未完成工作。
- [ ] 将聊天搜索 Escape 的 document 捕获监听接入正确生命周期：具名 removeEventListener 或 AbortSignal，覆盖 dispose、pagehide、重复卸载和重新 mount。
- [ ] 添加行为回归：卸载后旧实例不再响应全局事件；重新挂载仅当前实例响应；活跃实例的 Escape/搜索对话框、叠层优先级和持久化收尾保持原行为。不要只检查 add/remove 调用次数。
- [ ] 在相同 10-worker 配置下记录两个大套件及全量前后数据，区分已修复的生命周期正确性与尚未证实的性能收益。

### C. 收窄测试依赖、环境与静态读取

- [ ] 基础 fixture/helper 从轻量模块直接导入 layout；将共享事件常量放入合适的轻量 contract，避免为取常量加载完整 playground/app。检查引用及导入副作用，不改变产品模块边界。
- [ ] 逐一验证明确的纯逻辑 jsdom 候选后再移除 pragma；其他文件先看依赖链，保留需要真实 Storage/DOM 语义的测试，不能用全 mock 抹去浏览器语义来降低耗时。
- [ ] CSS 文件清单/内容在单次测试执行内复用，保留 AST 缓存、完整扫描范围与负例；避免跨 watch rerun 使用过期内容。
- [ ] 针对最慢套件的 `vi.waitFor` 和完整 app mount 做定向 profile；可确定完成的异步操作采用明确的完成条件。保留关键完整 UI 流程，不批量替换为脆弱的固定 microtask 次数，也不为提速重写产品渲染架构。
- [ ] 记录 collect/environment/test 阶段以及全量收益；累计阶段耗时与墙钟时间分开解释。

### D. 减少资源构建重复，保留真实分发检查

- [ ] 将可复用打包工作与平台 manifest/license/provenance 装配分开评估，优先在测试 fixture 层复用不可变产物；确需改构建实现时保持输出及完整性校验一致，不引入依赖失效不明的持久缓存。
- [ ] 确定性验证仍执行两次真正独立的构建，不以同一缓存产物和自身比较。
- [ ] darwin/win32 的来源、许可证、文件 hash、独立 worker 启动契约继续覆盖；临时目录相互隔离且最终清理。
- [ ] 普通 `npm test` 及提交门禁继续运行原有发行契约。可改善测试内组织，不能仅把重测试从全量入口排除后宣称加速。
- [ ] 比较实际 esbuild 调用次数、该套件耗时和全量收益；若抽象成本高于实测收益，留下数据与具体不采用理由，经任务收尾明确处理，不把未实施项标成已优化。

### E. 同并发线程池实验与最终验收

- [ ] 所有结构优化后，在同样 10 workers、文件隔离开启、相同测试集合下顺序对照 forks / threads，每种至少 3 次，比较中位数与波动。
- [ ] 只有收益可重复且退出、子进程、全局恢复和必要原生模块兼容性验证通过，才采用 threads；切换默认池需覆盖 macOS、Windows 和现有 Linux CI。跨平台证据不足则保留 forks，注明实验结论，不阻塞已验证的结构优化。
- [ ] 核对最终普通 `npm test` 确实解析为当前本机 10 workers；完整测试集合、现有跳过项和断言覆盖不因优化缩减。新增必要回归可增加数量，所有差异逐项解释。
- [ ] 运行定向回归、`npm test`、`npm run build`、`npm run docs:check`、`git diff --check`；涉及聊天运行时 listener 时做隔离 WebView 的搜索 Escape、重复打开/关闭及销毁后行为验证，按实际 UI 变更遵循仓库 UI workflow。DComp 不作门禁。
- [ ] 汇总阶段收益、剩余瓶颈、已采用/放弃方案和回滚点，更新现有调查报告/相关长期事实，再按任务规则移动状态并生成索引。

## 性能验收口径

- 主要比较是 **优化前 10-worker forks 与优化后 10-worker forks**，这样结构收益不被并发调整混淆；池切换再单独对照。旧 14-worker 仅作历史参考，不能把 14→10 的资源下降算作消除重复工作的收益。
- 测量在固定机器、对应基线/优化提交、相同 Node/Vitest、测试集合与缓存条件下串行进行，至少 3 次取中位数，并保留范围、背景负载、退出码、通过/失败/跳过数。发生无关代码变更则重建对照，不混用数据。
- 同时记录墙钟耗时、进程树累计 user+sys CPU、采样 CPU/RSS 峰值、慢文件及阶段耗时；RSS 是共享页可能重复计量的合计值，采样峰值可能漏过短峰，不能伪装成独占内存或整机实时占用。
- 不预设尚未测量的秒数或百分比。至少报告可复现的重复工作减少及其耗时/CPU收益；全量中位数不得出现超出重复运行波动的无解释回退。收益落在噪声内时明确标注未证实，生命周期缺陷修复的正确性单独验收。
- 增量/related 测试仅用于开发反馈；动态 readFile 读取的 CSS、Rust、配置依赖不保证被模块图识别，不能替代完整提交门禁。

## 风险与回滚

- 完整清理可能暴露原先依赖泄漏状态或迟到异步回调的测试，修正真实隔离问题，不用统一扩大超时、关闭隔离或新增 skip 绕过。
- helper 拆分注意循环依赖、mock 提升及导入副作用；CSS 缓存注意 watch 生命周期；构建复用注意平台字段和产物可变性。
- 按 A/B/C/D 分开可回滚提交；有问题时回退具体优化或线程池选择，保留独立有效的生命周期修复。不要回滚其他并行任务的改动。
- 未授权正式发布、凭据/权限变更或更换测试工具链；本任务不涉及这些操作。

## 证据与当前回执

- 调查证据：[测试资源占用调查](../../material/reports/test-performance-investigation-2026-11-01.md)。其中 `/tmp` 原始文件仅为当时本机产物，不承诺长期存在；实施验证需保留可复现方法和脱敏结果摘要。
- 2026-11-01：用户已确认本地 10-worker 方向；本轮只创建任务，所有实施验收项仍待执行。
- 2026-11-01 提交前检查：`npm test -- --maxWorkers=10` 首次运行 100.96 s，`src/bootstrap/e2e-ai-model-pool-view.test.ts` 两个用例达到 5 s 超时，其余 5,480 项通过；该文件单独复测 4/4 通过，随后相同 10-worker 全量复测 49.03 s、389 文件通过、5,482 用例通过 / 1 跳过。采样时存在其他 Rust 编译等背景负载，不能仅凭重试通过断定超时根因。`npm run build`、`npm run docs:check` 与 diff 检查通过。本次验证使用包含其他未提交改动的当前工作树，仅为文档提交检查，不作为 A 的固定基线，也不表示默认配置已改为 10 或优化已经实施。
