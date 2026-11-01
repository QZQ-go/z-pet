ID: ZP-2026-0160
Kind: maintenance
Priority: P1
Title: 测试性能优化与本地 10 worker 并发预算
Owner: qzq
Created: 2026-11-01
Updated: 2026-11-02
Scope: vitest, test-lifecycle, test-helpers, pi-resource-tests, css-contract-tests
Source: 用户确认本地保留 10 个 worker，要求消除无效开销并形成可执行任务
Depends-On: 无前置任务；以实施时工作树及测试集合重新建立基线
Related: docs/material/reports/test-performance-investigation-2026-11-01.md

# 测试性能优化与本地 10 worker 并发预算

## 当前交接摘要

2026-11-02：A→E 全部实施并验收，任务完成。交付提交（dev 分支）：`1d605ed6`（A 配置）、`cb54bfc6`（B 生命周期）、`6c4a58c1` + `57c15ac1`（C 依赖收窄）、`1e833a6e`（D 构建复用）。最终门禁全绿：`npm test` 390 文件 / 5,487 通过 + 1 跳过（5,488）、`npm run build`、`npm run docs:check`、`git diff --check`，并通过隔离 WebView 的聊天搜索 Escape 行为验证。threads 实验有可重复收益但缺跨平台证据，按验收规则保留 forks 默认。

## 目标与边界

1. 在当前 15 核开发机上，让普通 `npm test` 默认最多同时运行 10 个 worker，保留手动 CLI 覆盖；兼顾其他低核数宿主，避免自动启动超过其可用能力的 worker。10 是 worker 并发上限，不是整棵进程树或 CPU 核数的硬限制。
2. 优先减少完整运行耗时、累计 CPU 时间和无效分配，保留测试集合、文件隔离和关键集成契约。CPU 峰值下降本身不是提速验收。
3. 修复测试用例之间的实例保留，并补齐调查发现的聊天 document listener 生命周期遗漏。
4. 本轮不升级 Vitest/Node、不换 DOM 模拟器、不大规模重构 UI、不调整 Rust/DComp 测试策略；不以新增 skip、删断言、关闭隔离、延长超时或让默认全测漏跑发行契约来获得数字提升。
5. CI 资源策略保持现有语义；本地上限不得意外让较小 CI runner 过度并发。线程池切换属于同并发下的后续实验，不能直接认定 threads 必然更好。

## 实施与验收记录

### A. 固定 10-worker 基线并落地本地默认值

- [x] 基线条件：提交 `5c1b67e7`、工作树干净、Mac17,9 / 15 核 / 48 GiB、Node v22.15.0 / Vitest 3.2.6、调查报告同机。背景负载记录（WebKit/WindowServer/虚拟机/Docker/用户 z-pet debug 实例，1 分钟均值 5–12，未关闭用户应用）。另有并行 OpenBitFun 会话于 23:17 起短时运行 `vitest run ops/pi/`，未与本任务测量重叠。
- [x] 预热 1 次（27.67 s，不计数）后 3 次 `npm test -- --maxWorkers=10`（forks、隔离开启）：real 27.84 / 29.99 / 33.58 s，**中位 29.99 s**；user+sys 286.25 / 309.23 / 334.53 s；采样 CPU 峰值 ~1200%（约 12 核，含主进程与 esbuild）、采样 RSS 峰值 3852–4085 MiB（共享页合计，非独占内存）。389 文件 / 5,482 通过 + 1 跳过，与调查集合一致。
- [x] `vitest.config.ts` 落地 `resolveLocalMaxWorkers()`：非 CI 宿主 `min(10, max(1, availableParallelism-1))`，`CI=true` 返回 undefined 保持 Vitest runner 感知默认；不设 minWorkers，不另建测试入口。
- [x] 解析实测（进程树编号 worker 计数）：普通 `npm test` 恰好 10 workers；`CI=true` 14（本机默认）；`--maxWorkers=4` 4。新增 `src/vitest-config.test.ts`（3 用例）锁定大核封顶 / 小核收敛 / CI 语义。CI 侧 `npm test` 无显式 worker 配置，Gitea `z-pet-linux-container` runner 保持既有默认解析。
- [x] AGENTS.md「常用命令」记录 10-worker 本地预算、CLI 覆盖与同机全测串行协调要求。

### B. 完整释放 UI 测试实例与聊天监听

- [x] 新增 `src/test-mount-registry.ts`：`track(cleanup)` 包装为 once 语义，`releaseAll()` 逆序兜底释放。两个大套件全部 mount 调用接入（chat 118 处、ai-settings 84 处），afterEach 先释放实例再恢复 timers/globals/mocks；手动清理过的实例不重复执行。
- [x] 异步收尾依赖 dispose 内既有 `persistence.flush()`，不引入无界等待；不靠 body 清空或 pagehide 用例顺带清理。
- [x] `pet-chat-app.ts` 搜索 Escape 的 document keydown capture 改为具名 `handleDocumentSessionSearchEscape`，`handlePageHide`（pagehide 与 dispose 共同路径）中按 capture 标志移除；闭包不再随 document 保留。
- [x] 行为回归（jsdom，2 个新用例）：重复 dispose 安全；dispose 后旧实例（root 仍连接）不响应 document Escape、对话框保持原状；重新挂载仅当前实例响应；pagehide 后监听同样释放。断言基于 DOM 行为而非 add/remove 调用次数。
- [x] 单套件前后（单文件运行，同机）：chat 124→126 用例 real 10.88→10.83 s；ai-settings 104 用例 real 13.78→14.01 s。墙钟均在噪声内；采样 RSS 峰值 chat 1509→1428 MiB、ai-settings 1990→1924 MiB（方向性，单次）。**生命周期正确性单独验收，性能收益未证实**——泄漏本就随 Vitest 文件级 jsdom 销毁结束，不构成跨进程泄漏。

### C. 收窄测试依赖、环境与静态读取

- [x] `pet-app/test-helpers.ts` 改从 `../pet-app/layout` 直接导入 `resolvePetLayoutContract`（原经 `src/pet-app.ts` 完整应用入口，39 个导入）。事件名 contract 移入轻量 `src/playground/pet-action-workflow-events.ts`，demo 原地再导出保持既有导入路径；console helper 与 2 个测试文件改走轻量模块。产品模块边界未变。
- [x] `pet-feedback-target.test.ts`（纯坐标逻辑）与 `pet-visibility-reason.test.ts`（全 mock invoke）逐一验证依赖链后移除 jsdom pragma；未触碰其他 126 个 jsdom 文件。
- [x] `styles.test.ts` 的 `readOtherStylesheets()` 加单次执行内缓存（文件隔离下每次运行重评估模块，watch rerun 不携带过期内容；返回浅拷贝）。41 个 CSS 从每次全量重扫重读（repoRules 未命中 × 全树遍历 + 3 处直接调用，最坏 ~44 次）收敛为 1 次；AST 缓存、扫描范围与负例不变。
- [x] ai-settings 套件 61 处 `vi.waitFor` 换 `waitForUi`（任务轮转驱动，20 轮上限后回退 vi.waitFor，断言语义不变、无固定 microtask 次数）。垫片 profile 实测：63 次等待共 2,624 ms，53 次各睡满 50 ms 轮询周期（占套件测试阶段 ~23%）；套件 real 14.01→12.45 s（轮转上限 12→20 再收 0.4 s）。完整 app mount 全部保留。
- [x] 阶段与全量：C 后全量 real 27.92 s / user+sys 278.68 s（低于 3 次基线的最低 286.25 s）；Duration 累计 transform 7.67 s、collect 44.06 s、environment 29.59 s、tests 144.20 s（并行累计，非墙钟）。

### D. 减少资源构建重复，保留真实分发检查

- [x] `build-runtime.mjs` 拆出 `validateRuntimeInputs()` 与 `buildRuntimeBundles()`：4 个 esbuild 入口 + 依赖清点 + 许可证装配只由锁定输入决定，与 preparedNode 无关；`buildRuntime` 增加 `bundles` 复用参数与返回字段。平台 license/notices/manifest 在 content 拷贝上单独装配，不回写共享工件。
- [x] 确定性用例保持两次真正独立的完整构建并断言 manifest 相等；复用变体每次调用仍重新校验 lock/esbuild/SDK。
- [x] darwin/win32 的 manifest 平台字段、Node license 字节与 hash、不携带可执行文件、THIRD-PARTY-NOTICES 覆盖不变；临时目录隔离并由 afterAll 清理。
- [x] 普通 `npm test` 与提交门禁继续运行全部发行契约（无测试被移出全量入口）。
- [x] 数据：esbuild 成功路径 16→8 次；单套件各 3 次取中位 3.58→2.39 s（−33%）；隔离直测复用构建 622→16 ms。抽象成本低于实测收益，采用。

### E. 同并发线程池实验与最终验收

- [x] 交叉测量（基线 worktree vs HEAD、forks vs threads，3 轮 × 3 配置串行）：第 1 轮三方同步劣化至 ~56 s 判为环境噪声剔除；干净 2 轮中 before-forks 37.78/33.33 s、after-forks 33.12/33.89 s、after-threads 30.14/30.84 s。threads 在全部 5 次有效运行中快于 forks 8–13%，sys 时间稳定更低（~36 vs ~44 s），集合与退出码一致。
- [x] **不切换默认池**：收益可重复但仅覆盖 macOS 本机，缺 Windows 与 Linux CI 证据；按验收规则保留 forks，结论记录于调查报告。结构优化不依赖池切换。
- [x] 最终普通 `npm test` 解析为 10 workers；集合从 389 文件 / 5,483 用例增至 390 / 5,488：+3 vitest-config、+2 chat 生命周期回归，其余无增删；跳过项仍为既定 1 项。
- [x] 门禁：最终 `npm test` 390 文件 / 5,487 通过 + 1 跳过（real 26.68 s）、`npm run build`（tsc + vite + build:pi）、`npm run docs:check`、`git diff --check` 全部通过。聊天监听在真实 dev server（复用既有 1420 实例）+ ego 浏览器验证：搜索对话框 3 轮打开/输入/Escape 关闭、reload（pagehide 销毁 + 重挂载）后行为正常、会话菜单叠层优先级保持（Escape 先关菜单、搜索框保留）、无页面错误。DComp 不作门禁。
- [x] 收尾：更新调查报告实施结果与测量纪律教训，本文件移入 done/ 并重建索引。

## 性能验收结论

- 主要对照（优化前后 10-worker forks）：逐项重复工作减少均已单独证实（CSS 44→1 次全量读、esbuild 16→8 次、2 个 jsdom 环境移除、waitFor 2.6 s 睡眠消除、pi 套件 −33%）；全量墙钟在冷机条件下多次落在 26.7–28.2 s（基线中位 29.99 s），收益方向一致但部分落在重复运行波动内，**全量墙钟收益标注为方向性、未单独证实**。
- 测量纪律：本机连续全核测试 ~15 分钟出现热漂移（同代码同配置 ~28→~36 s），跨时段绝对值不可混比；E 的 forks/threads 对照采用同条件交叉测量。1 分钟 load 滞后且受自身历史运行影响，只能作参考。
- 增量/related 测试仍不替代提交门禁（动态 readFile 的 CSS/Rust/配置依赖不在模块图内）。

## 风险与回滚

- 完整清理未暴露依赖泄漏状态的用例（两套件全绿一次通过）。
- A/B/C/D 独立成提交可单独回滚；`57c15ac1` 为 C 的类型修正。回滚 D 需同时回滚测试与构建两侧；回滚 B 的产品修复（`pet-chat-app.ts` 具名监听）保留测试登记亦可独立成立。
- 未涉及正式发布、凭据/权限变更或测试工具链更换。

## 证据与当前回执

- 调查证据：[测试资源占用调查](../../material/reports/test-performance-investigation-2026-11-01.md)（含 2026-11-02 实施结果回填）。原始测量数据保存在本机 `/tmp/zpet-0160/`（measure.zsh 脚本、各次 .out/.err/.samples、per-test JSON），为当时本机产物，不承诺长期存在。
- 2026-11-01：用户确认本地 10-worker 方向；创建任务（提交 `5c1b67e7`）。
- 2026-11-02：实施提交 `1d605ed6` / `cb54bfc6` / `6c4a58c1` / `1e833a6e` / `57c15ac1`，本文档移入 done/。
