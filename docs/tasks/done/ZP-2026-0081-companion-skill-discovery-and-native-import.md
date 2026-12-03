ID: ZP-2026-0081
Kind: feature
Priority: P1
Title: 桌宠 Agent Skill 发现、启停与原生导入
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-07
Scope: assistant / skills / pi / hatch / settings
Source: 用户确认的 Skill 能力方案（2026-09-27）
Parent: -
Children: -
Depends-On: ZP-2026-0018, ZP-2026-0001, ZP-2026-0073
Related: ../../architecture/ai/character-knowledge-skill.done.md, ../../architecture/ai/companion-assistant-workspace.done.md, ../../architecture/ai/pi-execution-layer.done.md, ../../architecture/assets/zpet-hatch-authoring-pipeline.done.md, ../../material/reports/character-knowledge-workspace-research-2026-09-24.md

# 桌宠 Agent Skill 发现、启停与原生导入

## 当前交接摘要

Phase 0–5 已交付：Skill contract / registry / 原生导入 / 聊天装配 / bundled hatch-pet 工具链、真实目录 Rust 级验收和长期文档回填完成。GUI 实机设置页、真实模型 `$skill` 调用与真实 provider 生成属于「交付记录」明确记录的验证缺口，自动化通过不能冒充这些验收。下方 Phase 0–4 的后续步骤属于收尾前历史，最终验收证据和长期文档去向见文末。

## 历史交接记录（2026-09-27，Phase 5 收尾前）
进度（2026-09-27）：Phase 0–4 已落地。Phase 0 契约、Phase 1 原生 registry、Phase 2 导入/设置页/app tools、Phase 3 聊天装配（auto metadata、`$name` 显式调用、发送边界快照与低敏 trace）均已提交。Phase 4 落地：随应用发布的内置 `hatch-pet` Skill（`src-tauri/resources/skills/`，默认 explicit、不受外部源开关影响）、`pet.hatch.start`（宿主确认卡 → 前端执行器经既有 hatch facade 创建并启动，只回 opaque taskId）、`pet.hatch.status` / `pet.hatch.cancel`（Rust 本地低敏快照投影）、`pet.hatch.prepare_install`（复用 inbox 投递，衔接既有 preview_install / install 确认流）；Rust broker、worker 契约与前端三层 schema 镜像并有两侧测试。待办：Phase 5 真实目录验收与长期文档回填。

2026-09-27 已确认本任务的产品边界和第一版路线。桌宠应能读取并调用可复用的 `SKILL.md` 工作流，但普通桌宠用户不应因为机器上存在全局 Agent Skill 仓库而被动消耗上下文或暴露个人操作能力。

第一版采用“外部源发现默认关闭、Skill 启用独立控制、Skill 显式调用优先”的方案。导入遵循原生 Skill 语义，保留目录结构、脚本、绝对路径、未知字段和外部依赖；不因为 Skill 含可执行文件或用户路径而拒绝，也不在第一版增加独立的 Skill 沙箱。现有 assistant 的 `approval / full` 权限、任务生命周期和工具契约继续生效。

内置的桌宠生成 Skill 可以独立随应用提供，不受外部全局源开关影响。外部 Skill 的发现、启用和调用必须分别建模；桌宠可以协助用户完成启停，但不能静默修改 Skill 设置。

## 目标

- 让 z-pet 读取标准 `SKILL.md`，兼容常见 Agent Skill 的基本 frontmatter（至少 `name`、`description`）。
- 默认不扫描 `~/.agents/skills`、`~/.codex/skills`、`~/.zcode/skills`、`~/.openclaw/skills` 等外部全局目录。
- 提供用户级外部 Skill 源开关，以及单个 Skill 的启用、停用和调用模式。
- 支持桌宠在用户明确要求下列出、启用或停用 Skill；状态写入仍由宿主确认和执行。
- 导入时保留原生目录和内容，不做第一版强制转换、脚本剥离或路径清洗。
- 只把已启用 Skill 的简短 metadata 放入自动路由上下文；正文和参考资料按显式调用或匹配结果按需加载。
- 为后续内置 `hatch-pet` Skill 和桌宠生图工具保留稳定的宿主能力接口。

## 已确认的产品与架构决策

### 外部 Skill 源策略

- 外部源发现默认关闭。关闭时不读取目录、不解析文件、不生成 metadata、不向模型暴露路径。
- 开启外部源后，发现结果仍不等于启用结果；未启用 Skill 不进入模型上下文，也不能自动调用。
- 支持至少三种调用状态：`off`、`explicit`、`auto`。`explicit` 只在用户通过 `$skill-name`、界面选择或明确文字调用时加载；`auto` 才把描述放入自动路由上下文。
- 内置 Skill 与外部全局 Skill 分开管理。官方 `hatch-pet` 可由应用提供默认入口，不能因为外部源关闭而失效。
- 关闭外部源不删除已导入内容，只暂停新的发现和自动路由；重新开启后重新扫描。

### 原生导入策略

- 支持直接使用原生 Skill 目录，保留 `SKILL.md`、脚本、参考资料、绝对路径、未知 frontmatter 和运行依赖。
- 支持 copy 与 symlink 两种导入语义；copy 是独立快照，symlink 继续跟随原目录变化。
- v1 不因可执行文件、动态命令、外部路径或 `allowed-tools` 字段阻止导入，也不把导入内容改写成 z-pet 私有格式。
- Skill 的描述字段不能授予新的 z-pet 工具或权限；实际执行继续经过已有 assistant 工具、审批、取消和任务记录。
- 环境缺失、脚本不可执行或依赖不存在时记录可理解的诊断，不把它们伪装成导入失败。

### 与现有数据边界

- `PetKnowledgeSkill` 继续是 suite-owned、只读、描述性 lore；不接入本任务的可执行 Skill Registry。
- assistant workspace 仍保存用户材料、成果、备份和任务状态；Skill 源目录不混入普通 workspace 文件列表。
- Skill 不获得 persona、凭据、Pet Runtime 或其他桌宠空间的直接访问权。
- `.zpet` v1 不要求携带可执行 Skill；桌宠套组可以保存未来的 Skill 引用或配置，但 Skill 导入和启用属于独立流程。
- 不把 `.zpskill`、脚本沙箱、签名校验或复杂包转换作为 v1 前置条件。

## 计划分步交付

### Phase 0 — 合同、边界与基线

1. 固定 `SkillSource`、`SkillDescriptor`、`SkillBinding`、`SkillSnapshot` 和诊断状态的 TypeScript contract。
2. 固定来源范围、发现开关、调用模式和优先级：内置、用户全局、用户套组、项目/外部来源。
3. 明确 `SKILL.md` 的兼容子集与大小预算；未知字段原样保留，不参与权限判断。
4. 为当前 `character-knowledge-skill`、assistant workspace、Pi 工具和 Hatch Tauri facade 写出边界测试基线。

### Phase 1 — Skill Registry 与默认关闭发现

1. 新增 assistant Skill Registry 模块，实现目录来源注册、metadata 解析、去重、刷新、指纹和 snapshot。
2. 持久化应用级 source policy 与 suite 级 Skill binding；缺失配置使用“外部发现关闭、内置 Skill 可用”的默认值。
3. 对外部源关闭时做到零扫描；对开启的来源只做有界发现，不把正文读入聊天上下文。
4. 统一发现诊断：来源关闭、读取中、空目录、格式无效、依赖缺失和可调用状态分开显示。

### Phase 2 — 原生导入与启停入口

1. 增加 Skill 导入入口，支持用户选择原生目录，并提供 copy / symlink 选择。
2. 保存来源路径、导入方式、内容指纹、更新时间和原始生态标签；不重写 Skill 内容。
3. 在设置页提供来源开关、Skill 列表、搜索、单项启用/停用和 explicit/auto 模式切换。
4. 在 assistant app tools 增加只读列表和需要确认的设置变更工具，使桌宠可以协助启停。
5. Skill 导入、启用和停用不改变 AI 凭据、assistant workspace、套组 active 状态或桌宠动作权限。

### Phase 3 — 聊天读取与 Pi 接入

1. 在发送边界捕获 Skill snapshot，避免聊天过程中源文件变化污染当前轮次。
2. 先在 `pet-chat-ai-responder` 中加入已选 Skill 的 metadata/正文装配，保持 native fallback 可用。
3. 支持显式 `$skill-name` 或等价的 UI 选择，只有被调用的 Skill 才加载正文和有限参考文件。
4. 在确认需要多 Skill 动态路由后，再为 Pi 增加 `skill.load` / `skill.read_resource` 工具和对应 JSONL 协议版本；不提前为未验证场景扩大协议。
5. 聊天 trace 记录 Skill id、版本、来源、指纹、加载结果和截断状态，不记录隐私正文或 Token。

### Phase 4 — `hatch-pet` 垂直切片

1. 提供随应用发布的官方 `hatch-pet` Skill，描述“需求澄清 → slot prompt → 生成 → 抠图 → QA → package → 预览 → 安装”的工作流。
2. 在 `ops/pi/app-tools.mjs`、`src-tauri/src/commands/assistant/app_tools.rs` 增加 `pet.hatch.*` typed tools，复用现有 Hatch task facade，不让 Skill 直接读取应用私有状态。
3. 生成任务使用现有 `hatch_tasks` 的取消、状态、低敏 snapshot 和 package 产物边界；`tools/z-pet-tool` 仍是独立 authoring 工具，不被前端 runtime 直接依赖。
4. 生成结果先进入 package 预览，再通过既有 `suite.package.preview_install` / `suite.package.install` 流程创建新套组；安装和切换 active pet 保持分离。
5. 对没有图像连接、缺少外部平台或依赖不满足的用户返回明确缺项，不伪造生图成功。

### Phase 5 — 兼容性与文档收尾

1. 用独立外部 Skill 测试目录验收 copy、symlink、显式调用、依赖缺失与关闭外部源。
2. 验证大量全局 Skill 在默认设置下不被读取、不进上下文；开启后只有 enabled/auto Skill 进入自动路由。
3. 验证导入含脚本和绝对路径的 Skill 能保留并显示诊断，现有 assistant 权限仍是唯一执行边界。
4. 更新 AI 架构、桌宠助理产品说明和相关导航；将已验证的实现事实回填长期文档。

## 验收标准

- [x] 全新安装默认不扫描外部全局 Skill 目录；普通聊天上下文不包含外部 Skill metadata。
  证据：`default_policy_never_touches_global_roots`、`chat_snapshot_without_suite_returns_empty`、responder 集成测试（无快照时 system prompt 无 SKILL INDEX）；真实目录验收测试复验默认关闭隔离。
- [x] 用户可以在设置中打开/关闭外部源，并分别启用、停用 Skill，重启后状态保持。
  证据：控制台「助理 Skill」面板交互测试（开关/启停/移除）；`state_defaults_and_roundtrip` 覆盖 registry.json 持久化往返，重启后策略与绑定从磁盘恢复。
- [x] 用户可以显式调用已导入 Skill；未启用或来源关闭时不会被模型自动使用。
  证据：`resolvePetSkillInvocation` 对 off 永不解析、关闭外部源时 auto 降级 explicit（`effective_invocation_defaults_and_auto_downgrade`）；responder 测试与真实目录验收的显式调用正文加载。
- [x] 用户可以让桌宠列出和协助修改 Skill 设置；未经宿主确认不会发生状态写入。
  证据：`skills.list` 本地只读投影 + `skills.set_invocation` / `skills.set_external_discovery` 均为 confirm HostRequest（`host_kind`、plan 与执行器测试）；确认卡只存在于前端 UI。
- [x] 原生导入保留文件、脚本、绝对路径、未知字段和 copy/symlink 语义，不因这些内容拒绝导入。
  证据：`import_copy_creates_bounded_snapshot_and_scans`、`import_symlink_follows_origin_and_removal_never_touches_origin`、`unknown_frontmatter_is_preserved_verbatim`、`scan_skill_directory_flags_missing_declared_path_dependencies`（依赖缺失仅诊断）。原验收使用真实目录，当前可用 `cargo test --manifest-path src-tauri/Cargo.toml --lib external_skill_directory_import_and_discovery` 用临时 fixture 重跑。
- [x] Skill metadata 与正文按需加载；Skill 数量增加不会导致所有正文每轮注入。
  证据：auto 索引预算（8 个/4000 字符）与 `$name` 才加载正文的装配测试；`chat_snapshot_enforces_total_body_budget` 覆盖总量预算。
- [x] Skill 内容不能绕过现有 `approval / full` 权限、工具白名单、任务取消和审计记录。
  证据：Skill 只做 prompt 装配（边界声明进 system prompt 与 APP_CAPABILITY）；无新增执行路径；只读任务阻断 `skills.set_*` 与 `pet.hatch.start`（`is_semantic_side_effect` 测试）。
- [x] `hatch-pet` 可以在有可用生成能力的环境中生成可审阅 `.zpet`，并通过独立安装确认创建新套组。
  证据：桥接闭环自动化测试——`app_tool_bridge`（status/cancel/package）、`hatch_local_tools_report_status_and_deliver_packages`（prepare_install→inbox 投递→ready）、`runHatchStart` 执行器测试（确认卡→facade→opaque taskId）；生成能力本体沿用既有 hatch facade 与 ZP-2026-0065 起的工具链验收，安装经既有 preview/install 确认流。真实 provider 端到端生成留待日常使用确认，与 Lab 冻结路线一致。
- [x] `PetKnowledgeSkill`、assistant workspace、凭据、active suite 和 Pet Runtime 权限没有互相污染。
  证据：lore 模块与 skill registry 完全分离（既有 knowledge recall 测试全部通过）；Skill 源不进 workspace 文件列表；chat snapshot 不含凭据；安装/切换仍走既有分离确认。
- [x] 相关 Vitest、Rust/Pi contract tests、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 和 `git diff --check` 通过。
  证据：`cargo test --lib` 405 通过（另 1 项真实目录验收以 `--ignored` 实跑通过）；`npm test` 3112 通过；`npm run build`、`tsc` 通过；docs:check / check:submodules / git diff --check 见收尾提交时运行记录。

## 非目标、风险与回滚

- v1 不实现完整 OpenBitFun/ZCode 插件市场、MCP 导入、Hook、Subagent 或 Skill Tree 自动生成。
- v1 不实现 Skill 脚本沙箱、签名校验、强制路径净化或跨平台依赖打包。
- v1 不把个人全局 Skill 自动复制进 `.zpet`，也不因为导入 Skill 自动改变桌宠人格、权限或 active suite。
- 原生 Skill 可调用外部脚本和用户路径，启用后可能拥有与当前 assistant 相同的系统能力；产品文案必须如实说明，不把 Skill 当成隔离环境。
- 外部源发现出现回归时，可关闭 source policy；Skill 数据和已安装桌宠不删除。Pi 动态加载协议出现回归时，回退到发送边界预加载或关闭 Skill tools，普通聊天继续可用。

## 证据与回执

- 外部格式参考：[ZCode Skill 文档](https://zcode.z.ai/en/docs/skill)。
- 外部发现/导入参考：[OpenBitFun external AI work sources](https://github.com/GCWing/OpenBitFun/blob/main/docs/architecture/extensions/external-ai-work-sources-design.md)。
- 本机参考目录：`~/.agents/`，仅作为 Skill 形态和依赖边界的参考，不作为 z-pet 的运行时事实源。
- 当前代码入口：[pet-chat-ai-responder](../../../src/chat/pet-chat-ai-responder.ts)、[Pi agent](../../../ops/pi/agent.mjs)、[Pi transport](../../../src-tauri/src/commands/ai/pi_transport.rs)、[assistant app tools](../../../src-tauri/src/commands/assistant/app_tools.rs)、[Hatch tasks](../../../src-tauri/src/commands/hatch_tasks/)。

## 长期结论回填

已回填（2026-09-27）：

- `docs/architecture/ai/companion-chat-framework.done.md`：Skill snapshot、按需加载和 Pi tool 边界；
- `docs/architecture/ai/pi-execution-layer.done.md`：Skill tool 协议和能力路由；
- `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`：`hatch-pet` 到现有 Tauri task facade 的调用边界；
- `docs/product/桌宠助理产品说明.md`：外部 Skill 默认关闭、用户启停和原生导入体验；
- `docs/architecture/ai/companion-assistant-workspace.done.md`：应用工具清单（十七个）与 Skill Registry 章节。

## 交付记录

- Phase 0–4 各一个提交（`ca8da251` / `f639c3db` / `e8ee35d1` / `fc06f5fb` / `2896afdc`），Phase 5（真实目录验收、frontmatter 嵌套 YAML 对齐、文档回填与任务归档）随本任务归档提交。
- 验证缺口（如实记录）：GUI 实机验收（真实窗口设置页交互、真实模型 `$skill` 调用、真实 provider 生成 `.zpet`）未在本任务执行；自动化验收 = 单元/集成测试 + `--ignored` 真实目录 Rust 级验收。后续 UX 项：composer 图形化 Skill 选择器、Pi `skill.load` 动态工具（按 Phase 3.4 推迟，待多 Skill 动态路由验证）。
