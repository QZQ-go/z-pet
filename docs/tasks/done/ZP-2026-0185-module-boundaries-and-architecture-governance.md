ID: ZP-2026-0185
Kind: maintenance
Priority: P2
Title: 模块边界与架构治理路线
Owner: qzq
Created: 2026-11-28
Updated: 2026-11-29
Scope: architecture-map, module-ownership, dependency-boundaries, governance
Source: 2026-11-28 用户要求复核项目架构并制定长期模块治理方案
Parent: -
Children: ZP-2026-0185.1, ZP-2026-0185.2, ZP-2026-0185.3, ZP-2026-0185.4, ZP-2026-0185.5
Depends-On: -
Related: ZP-2026-0109, ZP-2026-0151, ZP-2026-0163, docs/material/reports/architecture-health-audit-2026-10-24.md, docs/material/reports/architecture-health-audit-2026-11-02.md

# 模块边界与架构治理路线

## 当前交接摘要

2026-11-29 Wave 1 已完成并提交：`docs/architecture/codebase-organization.done.md` 现在覆盖所有生产前端领域目录与主要 native command domain，标注 canonical owner、入口、持久化、composition root / adapter、测试及正式 / 开发 / 冻结状态。已核实 `state ↔ suite`、`state ↔ gallery`、`suite → shell` 等现有依赖边，修正聊天数据库为 profile `data/conversations/chat.sqlite`，并为架构总览增加实核 `Verified` / `Code-Anchor`。

Wave 2 已完成第一条真实 seam，并记录为 child task `.1`：动作编排 renderer、view model 与 preview contract 迁入 `src/action-authoring/`，console 和 playground registry 均消费该 owner；正式 `console → playground` import 已清零，历史路径保留为兼容 re-export。runtime projection shape 和舞台基准尺寸归 runtime contract，preferences / AI 宿主检测改走 `shell/runtime-environment`。`src/module-boundaries.test.ts` 使用 TypeScript AST 扫描 production imports、re-exports 和 literal dynamic imports，区分 type-only 与 value edge；自动禁止 domain core → surface / composition roots 与 console → playground，并以精确 allowlist 记录 authoring 消费的 console primitives。

验证于 2026-11-29 完成：`npm test` 431 files、6148 passed、2 skipped；`npm run build` 与 `npm run docs:check` 通过。真实 console blueprint 在 1100×760、820×620、560×420（DPR 1）检查，`documentElement.scrollWidth` 分别等于 viewport width，状态组选择保持 `aria-selected` 与焦点。浏览器样张只在临时目录，不提交 Git。全量测试曾发现 AI profile paths 测试 mock 旧环境模块，现已改为 mock 新 host adapter 并复验通过。

最近两轮专项审阅发生在 2026-10-24 和 2026-11-02。11-02 审阅的七项问题已由 [ZP-2026-0163](../done/ZP-2026-0163-async-state-and-image-contract-hardening.md) 修复并加入回归。该审阅没有复核 10-24 报告中的全部二十项发现，本路线不默认把历史审计当作完整销项证据。

当前阶段交付：Wave 1 owner map、Wave 2 AST import policy 与第一条正式 authoring ownership slice 均已完成。证据提交为 `afb758f0`、`1b3fe517`、`c9f8a446`。

[0185.4](./ZP-2026-0185.4-cross-domain-edge-policy-closure.md) 已完成跨域复核、图库与动作词表的 owner 收敛及全 `src/` AST 门禁。[0185.5](../deferred/ZP-2026-0185.5-runtime-preview-projection-contract.md) 记录试演 DTO 的独立收敛范围和重启条件。

## 目标

建立一份维护者可以直接使用的模块地图，使每个领域都能回答以下问题：

- 谁拥有 canonical model、业务规则、持久化事实与应用入口。
- 哪些模块可以依赖它，跨模块调用使用什么稳定契约。
- 哪些文件只是组合根、adapter 或兼容入口。
- 哪些依赖方向由测试自动约束，哪些例外是经过记录的有意设计。
- 何时按独立子任务收敛模块，何时保留现有目录和组合根。

治理以当前单包 Tauri 产品为基线，优先明确逻辑边界、单向依赖和契约测试。只有出现独立构建、部署、版本、复用或权限隔离的实际需求时，再评估 npm package 或 Cargo crate 拆分。

## 当前事实与审阅基线

### 已有基础

- `src/` 已按职责拆成 `bootstrap`、`pet-app`、`console`、`chat`、`suite`、`runtime`、`asset-store`、`state`、`ai`、`assistant`、`gallery`、`backup`、`diagnostics`、`update`、`skills`、`hatch`、`resize-editor`、`shell`、`playground`、`story`、`lab`、`assets`、`styles` 等模块或静态资源目录。
- 大量前端与 Rust 测试和领域代码共置。前端 AST 运行时依赖扫描未发现多文件运行时强连通分量。
- 运行时、动作时长、调度、套组包、用户 profile、AI、聊天持久化、助理工作区、诊断、备份和宿主窗口已有相应长期文档或 ADR。
- Tauri IPC policy 对命令来源与窗口 caller 做显式授权，profile 路径有绕过统一解析入口的源码检查。`lib.rs` 集中注册命令是权限与宿主组合根的一部分，应保留统一事实源。
- `npm run docs:check` 在本轮通过。通过只证明已配置的链接、状态、日期、锚点与任务索引规则满足门禁，不证明全量模块边界已核实。

### 需要治理的边界信号

| 领域 | 当前证据 | 治理判断 |
| --- | --- | --- |
| 架构地图 | [codebase-organization](../../architecture/codebase-organization.done.md) 的前端 / native 清单未覆盖多个现有领域目录；assistant、update、skills、backup、diagnostics、profile backup、resize-editor 等职责散落在其他文档或代码中 | 补齐事实地图，并区分当前实现、正式 surface、开发 fallback 和冻结领域 |
| `state` 与 `suite` | [pet-preferences-types.ts](../../../src/state/pet-preferences-types.ts) 使用 suite 模型；[pet-action-editor-model.ts](../../../src/suite/pet-action-editor-model.ts) 反向依赖 state 类型；[pet-preferences-suite-library.ts](../../../src/state/pet-preferences-suite-library.ts) 同时编排 suite 模型和 package 辅助逻辑 | 明确 suite canonical schema / invariants 与 preferences repository / snapshot 的 owner，收窄双向契约 |
| 正式 authoring 与 playground | [app-rendering.ts](../../../src/console/app-rendering.ts) 从 `playground/` 导入交互蓝图 preview 和 renderer，控制台把它用于正式工作区 | 把被复用的 authoring feature 交给正式领域模块；console 和 playground 保留 surface / demo adapter 职责 |
| Console renderer | [panels.ts](../../../src/console/panels.ts) 承载多域 view model / markup；`surface-state.ts` 等模块从 renderer 导入 section 与 filter contract | 把稳定的 section / navigation contract 与领域 view model 从大 renderer 入口分离 |
| 前端组合根 | [pet-chat-app.ts](../../../src/chat/pet-chat-app.ts) 约 4,058 行且 mount 流程占绝大部分；[pet-app.ts](../../../src/pet-app.ts) 仍包含缩放编辑器的跨窗生命周期流程 | 先看职责、变更关联和生命周期 owner，再拆成可独立命名与测试的 controller |
| Native 服务 | `commands/assistant/mod.rs`、`assistant/app_tools.rs` 与 `commands/app_update.rs` 是较大的 orchestration / service hub；文档地图覆盖不完整 | 先梳理各自状态 owner 与调用 seams；拆分方案分别立项，不按行数机械切片 |
| 文档 freshness | 架构目录共 41 篇文档，其中 13 篇实际带 `Verified` 元数据；强制 freshness 集合目前覆盖四篇文档 | 优先覆盖 canonical code map 和高变更 owner contract，按内容核验，不批量刷新日期 |

规模、文件长度和依赖边数量用于定位检查对象，不单独构成缺陷。旧审阅中的具体问题按相应任务和回归判断，不在本任务里重开或重新宣称已修复。

## 目标模块模型

以下是治理目标方向，Wave 1 会用代码事实校准每个目录的唯一 owner、依赖和例外，不要求把目录一对一重排成此表。

| 逻辑职责 | 当前主要落点 | 目标 owner |
| --- | --- | --- |
| 启动路由与组合 | `src/main.ts`、`src/bootstrap/`、`src/pet-app.ts`、`src/console/app.ts`、`src/chat/pet-chat-app.ts` | 各 composition root 选择并接线实现，不持有跨域 canonical 规则 |
| 产品 surface | `pet-app/`、`console/`、`chat/` UI、`gallery/`、`resize-editor/`、`playground/` | 管理 DOM、局部交互状态和用户操作转换；不成为领域 schema 或持久化事实源 |
| Pet suite 与 authoring | `suite/`、动作 authoring 的现有 playground / console 实现 | suite owner 管 canonical suite / action model 与规则；正式 authoring feature 持有蓝图 view model 和 renderer；各 surface 通过稳定 feature API 使用 |
| Pet runtime 与资产 | `runtime/`、`asset-store/` | runtime 管运行态、调度与动作执行；asset store 管素材引用和图片 / 几何事实；runtime 通过 runtime projection 消费整理过的配置 |
| 用户应用状态 | `state/`、Rust `profile.rs` 与 preferences commands | state service / repository 管用户配置快照、revision、提交和 profile adapter；suite 领域规则由 suite owner 提供 |
| Companion 与 AI | `ai/`、聊天 session / persistence、`assistant/`、`skills/` | AI Gateway 管 provider / credential 边界；chat 管会话与消息事实；assistant 管授权工具和工作区执行；skills 管资源发现与 package contract |
| 本机平台服务 | `shell/`、`src-tauri/src/commands/`、`platform/`、`backup/`、`diagnostics/`、`update/` | host adapter / domain service 实现各自 I/O、策略和生命周期，不把 OS 细节泄漏到纯业务模型 |
| 冻结 / 历史实现 | `story/`、`lab/` 等 | 清楚标注产品入口、构建入口和测试入口；没有明确解冻任务时保持封存 |

### 依赖方向原则

1. 组合根负责构造依赖并连接生命周期，可以同时引用上层 surface 和底层 owner。
2. 纯领域模型、规则和 projection 不依赖 console、playground、browser DOM、Tauri command facade 或具体宿主窗口。
3. 一个领域消费另一个领域时，依赖对方的 owner contract / application API；不得从消费方目录反向导入 renderer 或组合根。
4. 持久化、网络、窗口、文件系统和平台能力由 adapter 提供。领域服务通过窄接口使用能力，或由应用组合根注入现有 client。
5. 公共类型放在真正拥有语义的领域；避免以 `shared`、`common` 作为无 owner 的跨域对象仓库。
6. 跨窗口事件、native invoke、兼容 re-export 和开发 fallback 都需要明确协议 owner。旧入口可以暂留，不能在兼容层增加新实现。
7. 边界检查采用明确的允许 / 禁止方向和少量带理由的例外。类型依赖与运行时值依赖分别扫描，避免把类型引用循环误报为运行时执行环。

## 参考项目的借鉴范围

- OpenBitFun 的架构资料采用 Apps、Assembly、Adapters、Services、Execution、Contracts 的分层，强调稳定 owner、最小契约和由组合层向下依赖。z-pet 借鉴这些约束原则，不照搬其多产品、多 crate 的物理分层。
- OpenCode 将 client 与 server contract 连接起来，同时明确 server 仍留在主 package，只有能独立编译的 contract seam 才进一步抽出。z-pet 先治理内部依赖和可测试接口，物理 package 拆分等待具体需求。
- OpenClaw 的插件架构以显式 capability registration 和类型化 API 收口扩展调用。z-pet 可采用“owner 提供窄能力契约”的方式治理 assistant / skills 和 host adapter；当前不因此建立通用插件平台。

参考入口：[OpenBitFun product architecture](https://github.com/openBitFun/OpenBitFun/blob/main/docs/architecture/product-architecture.md)、[OpenCode client](https://opencode.ai/docs/build/client/)、[OpenCode server package extraction](https://github.com/anomalyco/opencode/blob/dev/packages/opencode/specs/effect/server-package.md)、[OpenClaw plugin architecture](https://github.com/openclaw/openclaw/blob/main/docs/plugins/architecture.md)。

## 分阶段路线

每个代码迁移阶段单独建立子任务，子任务记录具体调用链、允许行为变化、反例测试和回滚范围。当前仅建立父级路线，不预先承诺所有候选切片都必须实施。

### Wave 1 — 当前 owner 地图与边界清单

- 对照所有 `src/` 顶层领域目录和 `src-tauri/src/commands/` 实际模块，核对已有 architecture / product / ADR 文档。
- 每个领域记录 canonical owner、public entry、composition root、持久化 owner、主要上下游、测试入口和状态（正式、辅助、开发 fallback、冻结）。
- 单独列出当前 cross-domain 依赖边，说明目标、风险与计划处置。至少核对 `state ↔ suite`、`console → playground`、`runtime/state → pet-app`、`suite → shell`、`state → gallery`。
- 更新 `docs/architecture/codebase-organization.done.md`、`docs/architecture/INDEX.md` 和必要的 `docs/AGENT_NAV.md`，保持当前实现描述与目标方案分层。
- 在本轮人工验证的核心文档加入准确 `Verified` / `Code-Anchor`；不为未核验的其他文档批量刷新日期。

### Wave 2 — 可执行的依赖边界

- 基于 Wave 1 最终 owner 划分建立 AST import-boundary 检查，至少区分 type-only 与 runtime value imports。
- 先约束稳定、影响大的规则，包括 domain core 不导入 UI / host composition root，正式 surface 不依赖 playground 实现，suite 和 state 之间只保留确定的单向 contract。
- 每条规则覆盖允许样例和禁止样例，并对兼容入口、平台 adapter 等必要例外建立窄 allowlist 和理由。
- 继续保留并整合现有局部 boundary tests，不以单一巨型测试脚本替代 owner 各自的契约测试。

### Wave 3 — 第一批所有权收敛

候选子任务按 Wave 1 证据立项，优先级建议如下：

1. 将正式蓝图 authoring 功能移到有产品语义的模块，console 和 playground 复用同一 owner API。
2. 收敛 suite / state 的类型与值依赖，确定 suite canonical model 的 owner，再调整 preferences facade / operations。
3. 把 console section / navigation contract 和跨域 view model 从 `panels.ts` 分离，降低状态模块对 renderer 的反向引用。

每个子任务保持运行行为和存储 schema 不变，除非该子任务明确说明并获接受新的产品 / 数据契约。

### Wave 4 — 大型组合根与 native service hub

- 按 Git 变更热点、同次修改文件共现、缺陷复现和测试覆盖，分别审查 chat mount、pet-app resize lifecycle、assistant task lifecycle、app updater pipeline。
- 每次只选一个 owner / lifecycle seam，先补领域级回归，再抽取 controller / service，最后更新 architecture anchor 和地图。
- 对 Tauri `lib.rs` 继续集中维护 command registration / permission facts。setup helper 是否拆分单独评估，不能分散或复制权限总表。
- `install_jobs` 与 `pet_management` 即使存在流程相似，也先核对业务语义与恢复契约，再决定是否共享实现。

### Wave 5 — 持续维护

- 新领域入口和跨域依赖在发生时同步回填 owner map 与 import policy。
- `Verified` 覆盖随高变化边界逐步扩展；超过 freshness 门槛时核对职责和调用者，不只改日期。
- 依赖图、最大文件、目录统计只作为趋势信号。只有结合重复状态 owner、跨域修改范围或复现问题才安排拆分。

## 本路线非目标

- 不重写 runtime、AI Gateway、preferences CAS、Tauri IPC 或用户数据 schema。
- 不因前端 / Rust 代码规模把项目改为 monorepo，不以 directory count 或 LOC 作为完成指标。
- 不建立无领域 owner 的 `common`、`shared`、`core` 大桶或没有真实 caller 的抽象层。
- 不拆散 Tauri permission registry 和 `lib.rs` 命令注册事实源。
- 不将 playground demo、冻结的 story / lab 入口重新定义为正式产品 surface。
- 不把两次历史健康审计中的全部发现自动视作本路线的未关闭缺陷。

## 风险与回滚

- 目录移动可能破坏相对导入、动态加载、Vite chunk 与 CSS 聚合顺序。迁移子任务必须检查所有调用者和正常入口，并运行定向测试与 `npm run build`。
- 类型提取若没有固定 canonical owner，容易形成新的公共契约大桶。先定义一个具体 consumer 和 owner，再确定类型落点。
- import-boundary 测试过宽可能锁死临时组织方式。规则只约束架构意图，短期迁移例外必须有明确 owner 和退出条件。
- 组合根拆分若改变 await 顺序、取消范围或窗口生命周期，可能引入竞态。以 operation identity、generation、teardown 和 deterministic deferred tests 验证。
- 任何涉及用户数据、凭据、权限策略或格式兼容的行为变化独立说明风险、事实来源、验收与回滚；本路线中的结构整理默认不改变这些合同。

## 验收标准

- [x] 当前 architecture code map 覆盖所有生产顶层目录和主要 native command domain，并为每个标出 owner、入口和当前状态。
- [x] suite / state、正式 authoring / playground、chat、assistant、updater 的核心对象各有唯一 owner，允许依赖与已知例外均有记录。
- [x] 新增的依赖方向测试以 AST 识别静态 imports / re-exports，区分 type-only 和 value dependency；每条政策至少有允许与拒绝用例。
- [x] 第一条实现切片记录为 child task `.1`，具有行为回归、构建与文档验收；未改变用户数据 schema 或 runtime behavior。其他边界候选分别立项为 `.2` / `.3`。
- [x] 保留 IPC caller policy、profile path guard、Tauri 命令登记和现有 runtime / AI / persistence contract tests；全量测试通过。
- [x] architecture 更新同步任务看板和代码锚点，`npm run docs:index`、`npm run docs:check`、`npm test`、`npm run build` 通过。
- [x] 最终回填说明完成的边界规则、仍保留的例外、未实施候选及其重启条件；维护者已授权按本路线推进完成并收尾。

## 下一步

Wave 1 / 2 与实现切片 `.1` 至 `.4` 已完成。试演 DTO 由 `.5` 跟踪。chat mount、pet-app resize lifecycle、assistant task lifecycle、app updater 与 native service hubs 保留为按热点立项的候选，不以文件长度触发拆分。

## 收尾记录

2026-11-29 完成本路线交付。Wave 1 owner map 与 code anchors、Wave 2 AST import policy 和 action authoring 首条收敛切片均已落地；稳定政策由 `src/module-boundaries.test.ts` 守护。仍保留的窄例外包括 action-authoring 消费少量 console markup / select / header-action primitives、suite package open / save 使用 shell command adapter、runtime projection type 引用 suite DTO。Tauri `lib.rs` command registration、IPC caller policy、profile guard 与既有 runtime / AI / persistence contracts 保持集中并由全量回归覆盖。

后续切片 [0185.2](./ZP-2026-0185.2-suite-state-owner-contract-convergence.md) 和 [0185.3](./ZP-2026-0185.3-console-section-contract-separation.md) 已完成。chat mount、pet-app resize lifecycle、assistant task lifecycle、app updater 与 native service hub 仅在领域规则回流、跨域共变、缺少独立回归 seam 或 import policy 需要新例外时重启，并按单个 owner / lifecycle seam 立项。维护者于本会话明确要求完成本路线，长期事实按任务既定方向回填。

证据提交：`afb758f0`（进入 doing）、`1b3fe517`（Wave 1 owner map）、`c9f8a446`（Wave 2 boundaries / feature owner）。`npm test` 431 files、6148 passed、2 skipped；`npm run build`、`npm run docs:index`、`npm run docs:check`、`git diff --cached --check` 通过。浏览器尺寸验收记录见 [child task 0185.1](../done/ZP-2026-0185.1-formal-action-authoring-owner-boundary.md)。
