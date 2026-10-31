ID: ZP-2026-0001
Kind: feature
Priority: P2
Title: Hatch Authoring Pipeline Roadmap
Owner: qzq
Created: 2026-05-25
Updated: 2026-10-25
Scope: hatch-authoring
Source: docs/navigation/2026-05-25-hatch-pet-skill-pipeline-research.md
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/tasks/done/ZP-2026-0098-z-pet-tool-submodule-removal.md

# Z-Pet Hatch Authoring Pipeline Roadmap

## 当前交接摘要（2026-10-25）

本任务从 doing 转为 deferred，承接的是已冻结的 App 内 Lab 产品化旧路线。CLI 生成、QA、打包与 `.zpet` 消费边界已有实现；2026-06-10 的 [skill-first 路线决定](../../development/deferred/2026-06-10-hatch-skill-and-mcp-route.md) 已冻结 Lab，2026-10-02 工具链又迁为独立仓库。当前入口与边界以 [authoring pipeline 架构](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md) 为准：bundled `zpet-character-production` Skill / typed app tools、Inbox 在线安装和套组导入，不继续扩展 Lab UI。

重启条件：维护者明确重新投入 App 内 Lab 产品化，并先确认其与现有 Skill / Inbox 的职责及独立验收范围；没有该决定时不恢复旧 Phase 5/6。外部工具链维护在 `z-pet-tool` 独立仓库推进，不把本任务挂在主应用 doing 作为代理。

本轮只核对既有文档、实现边界和任务归属，没有重新执行生成或宣称全部长期目标已完成。以下阶段记录保留为历史；末尾旧建议不再作为当前开工指令。

> 2026-10-02 起素材生产工具链迁出主仓库：`z-pet-tool` 不再是 `tools/z-pet-tool` 子模块，改为独立仓库维护（见 Related 任务）。本任务正文中的 `tools/z-pet-tool` 路径为历史写法。

> 适用范围：规划 `z-pet` 从“批量生成素材”走向“用户一键生成可安装桌宠套组”的长期开发路线

## 这份文档回答什么

这份文档回答的是：如果 `z-pet` 想让用户一键生成自己想要的桌宠，当前更适合采用什么技术路线，以及应如何分阶段落地。

它不是当前已经完成的架构事实，也不承诺具体发布时间。稳定落地后的产品能力、数据边界和运行时职责，应分别回填到 `docs/product/`、`docs/architecture/` 和必要的 UI / 交互文档。

## 背景

`docs/navigation/2026-05-25-hatch-pet-skill-pipeline-research.md` 已经完成了对 OpenAI `hatch-pet` skill 的调研。该调研的核心结论是：桌宠生成的关键不在于某个单次 prompt，而在于把“从用户概念到可安装桌宠”拆成一条可恢复、可检查、可交付的生产线。

`z-pet` 当前已经有两块基础：

- 主应用中已有桌宠套组、套组图库空间、`.zpet` 导入导出和 installed asset store 的长期边界；
- `tools/z-pet-tool` 已有 `zpet-generate`、`bgremove`、`bgremove-pet-export` 等素材生成与透明导出能力。

但当前工具链更接近“素材池生产工具”，还没有形成“用户输入 -> 标准槽位素材 -> QA -> `.zpet` 包 -> 导入为新套组”的完整 authoring pipeline。

## 总目标

长期目标是让用户可以从应用内发起一键生成：

```text
文字描述 / 参考图 / 风格选择
  -> 生成桌宠身份基准
  -> 生成各语义槽位候选素材
  -> 自动抠图、归一化和 QA
  -> 生成 contact sheet 与预览
  -> 打包成 .zpet
  -> 导入为新的本地桌宠套组
```

对用户来说，目标能力是“生成一只可以立刻使用、继续编辑、导出分享的桌宠”。对工程来说，第一阶段终点不应是一堆图片文件，而应是一个可导入的 `.zpet` 或等价的 import-ready bundle。

## 非目标

第一阶段暂不做：

- 动画 spritesheet / atlas 运行时；
- 多帧动作系统；
- runtime 直接调用生图 API；
- `src/runtime/` 或 `src/asset-store/` 中的运行时 / 图片管理代码直接依赖 `tools/z-pet-tool`；
- 云端社区市场；
- 凭据、API key 或本机私有路径写入 `.zpet` 包；
- 完全无人工确认的高风险自动发布流程。

## 推荐总体路线

路线应分为三层。

### App 层：用户生成体验

App 层负责让用户表达“想要什么桌宠”，并承接生成结果：

- 输入桌宠名字、描述、参考图和风格；
- 展示生成进度与失败原因；
- 展示 contact sheet / 候选素材预览；
- 允许用户接受结果、局部重试或进入动作编辑继续调整；
- 最终把结果安装为一个新的本地桌宠套组。

App 层不应直接理解生图 prompt、抠图算法、QA 细节或 provider 私有协议。

### Authoring Pipeline 层：生成编排

Authoring pipeline 应优先落在 `tools/z-pet-tool`，作为可独立运行、可恢复、可 QA 的工具链。它负责：

- 创建 run folder；
- 维护 `zpet_request.json` 与 `jobs.json`；
- 生成 canonical identity；
- 按 slot profile 生成候选图；
- 执行背景移除、尺寸归一化和格式导出；
- 生成 QA 报告、contact sheet 和 summary；
- 打包 `.zpet` 或 import-ready bundle。

这层可以先以 CLI 方式落地，后续再由 Tauri command、sidecar 或任务服务接入 App。

### Runtime 层：只消费已安装套组

Runtime、orchestrator、scheduler、image manager 和 renderer 不理解生成过程。

它们只消费已经安装到应用状态和 asset store 中的 suite refs、action groups、runtime-facing image URL 和调度配置。生成出来的桌宠应通过既有导入机制进入套组库，而不是绕过套组 / asset store 边界。

## 第一阶段目标：单张语义素材套组

第一阶段建议只支持 `single-image-suite` profile，即每个动作或表情槽位对应一张透明素材图。

推荐默认槽位来自当前 `z-pet` 的陪伴动作语义，而不是照搬 Codex custom pet 的 `idle/running/waiting/review/failed` atlas 状态：

```text
idle
working
rest-phone
rest-tiptoe
rest-popsicle
rest-looking
feedback-head-pat
feedback-shy
feedback-phone-call
expression
expression-singing
expression-crying
expression-angry
expression-happy
expression-sleepy
expression-smug
expression-confused
```

后续可以把这组槽位抽象成 profile 配置，而不是写死在某个角色脚本中。

## 分阶段计划

### Phase 1：Run Folder 与 Manifest

新增 `zpet-hatch` 工作流的最小 prepare 能力。

建议命令形态：

```bash
uv run zpet-hatch prepare \
  --pet-name "小Z" \
  --reference "/path/to/ref.jpg" \
  --output-dir "/path/to/run" \
  --style "Q版动漫"
```

建议输出：

```text
run/
  zpet_request.json
  jobs.json
  prompts/
  raw/
  transparent/
  qa/
  final/
```

验收重点：

- run 记录不包含 API key、token 或本机敏感信息；
- 目标 slot profile、参考图 metadata、输出策略和 provider 配置可追溯；
- job 状态支持 resume 和局部 repair；
- 个人路径默认值与通用工作流配置分离。

2026-06-03 阶段进展：

- `tools/z-pet-tool` 已新增 `zpet-hatch prepare` CLI；
- 当前 `single-image-suite` profile 已生成 18 个 slot / prompt 绑定，其中 `工作态-认真查资料` 作为 optional gallery candidate；
- `prepare` 会创建 `zpet_request.json`、`jobs.json`、`prompts/`、`raw/`、`transparent/`、`qa/`、`final/`，并把参考图复制到 run folder 内；
- run manifest 只记录参考图相对路径、文件名、大小和 SHA-256，不写入环境变量凭据、token、绝对路径或 `file://`；
- `jobs.json` 已包含 pending 状态、attempts、raw / transparent / final 输出路径和最小 repair 建议，可作为后续 resume / repair 的状态基础。

### Phase 2：Slot Profile 与 Prompt Mapping

建立 prompt 组到 `PetVisualSlot` / action group 语义的映射。

建议能力：

- 支持默认 slot profile；
- 支持配置 prompt 标题与 slot id 的映射；
- 区分 active binding 与 gallery candidate；
- 允许某些 slot 标记为 required / optional；
- 生成 slot coverage report。

验收重点：

- 工具知道“全套素材”是什么；
- 不再只靠中文文件名或人工文件夹检查判断生成是否完成；
- 历史角色特例脚本可以逐步迁移为 profile 或示例配置。

2026-06-03 阶段进展：

- 默认 `single-image-suite` profile 已在 `zpet-hatch prepare` 中落地为显式 slot manifest；
- `jobs.json` 和 prompt 文件名均使用稳定 slot id，而不是中文 prompt 文件名；
- active binding 与 optional `gallery-candidate` 已在 request / jobs / QA 报告中分离；
- `zpet-hatch qa` 会生成 `slot-coverage.json`，按 required / optional 分别统计覆盖情况。

### Phase 3：透明导出、QA 与 Contact Sheet

在现有 `bgremove` / `bgremove-pet-export` 能力之上，增加套组级 QA。

建议命令形态：

```bash
uv run zpet-hatch qa --run-dir /path/to/run
```

建议输出：

```text
qa/contact-sheet.png
qa/asset-review.json
qa/slot-coverage.json
qa/run-summary.json
```

检查项至少包括：

- 必需 slot 是否齐全；
- 最终素材是否有 alpha；
- 是否近似全透明或全不透明；
- transparent bounds 是否贴边或异常；
- 文件尺寸、格式和体积是否异常；
- 每个最终素材能否追溯到 raw candidate 与 job；
- active binding 与 gallery candidate 是否清晰区分。

验收重点：

- 人和 Agent 都可以通过 contact sheet 快速判断整套是否可用；
- 硬性文件错误由脚本提前发现；
- 视觉质量问题可以记录为 review 结果，并支持局部重试。

2026-06-03 阶段进展：

- `tools/z-pet-tool` 已新增 `zpet-hatch qa --run-dir /path/to/run`；
- QA 会输出 `qa/contact-sheet.png`、`qa/asset-review.json`、`qa/slot-coverage.json` 和 `qa/run-summary.json`；
- 当前检查覆盖 final 素材存在性、PNG/WebP 格式、尺寸上限、alpha、全透明 / 全不透明、透明边界贴边、raw / transparent / final 追溯状态；
- optional gallery candidate 缺失会记录在报告中，但不会单独阻断 required suite 的 summary pass/fail。

### Phase 4：`.zpet` Package Builder

把 pipeline 结果打包为当前主应用可导入的 portable suite package。

建议命令形态：

```bash
uv run zpet-hatch package \
  --run-dir /path/to/run \
  --output "/path/to/MyPet.zpet"
```

包内容应贴合 `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`：

```text
MyPet.zpet
  manifest.json
  assets/*.webp
  thumbnails/preview.webp
```

Manifest 应填充：

- suite name；
- `appearanceRefs`；
- action groups / created action groups；
- `galleryItems`；
- package asset metadata；
- 可选非敏感 `aiPersona`。

验收重点：

- 包内只使用相对资源路径；
- 不包含作者本机绝对路径、`file://`、blob URL、Vite hash URL 或敏感凭据；
- 导入后创建新的本地 suite gallery space；
- 当前使用素材和候选替换素材都能随套组恢复。

2026-06-03 阶段进展：

- `tools/z-pet-tool` 已新增 `zpet-hatch package --run-dir /path/to/run --output /path/to/MyPet.zpet`；
- package 阶段会重新运行 QA，只有 required slot 全部可用且 blocking asset 检查通过时才写包；
- 当前 `.zpet` zip 包含 `manifest.json` 与 `assets/*.webp` / `assets/*.png`，包内 asset 路径全部为相对路径；
- manifest 已写入 suite name、package `appearanceRefs`、当前主应用可识别的 action groups、`galleryItems` 和 package asset metadata；
- optional gallery candidate 只有在 final 素材存在且 QA 通过时进入 `galleryItems`，缺失时不会阻断包生成；
- 已用主应用 `parsePetSuitePackageArchive` 对工具链生成的临时 `.zpet` 做 smoke，确认当前 manifest / assets 能被现有导入包解析链路接受。

2026-06-04 阶段进展：

- `zpet-hatch package` 会把 QA contact sheet 派生为 `thumbnails/preview.webp` 写入 `.zpet`，用于后续 App 或 Agent 审阅包内容；
- 主应用 `.zpet` archive / bundle 层已支持保留可选 package preview payload，同时继续兼容不带 preview 的旧包；
- preview 不进入 manifest `assets`，导入时不安装为 runtime 素材，仍保持 suite 素材恢复与审阅缩略图的边界分离。
- `.zpet` 导入 summary 已增加 `hasPreview`，Hatch 安装成功和重复安装反馈会提示包内含预览图，为后续安装前 contact sheet review 面板打底。

### Phase 5：App 内一键入口

当 CLI pipeline 稳定后，再接入主应用 UI。

建议产品形态：

- 控制台中新增“生成桌宠”入口；
- 用户填写描述、上传参考图、选择风格和目标 profile；
- 应用展示任务状态、失败原因和 contact sheet；
- 用户确认后导入为新套组；
- 导入后可直接切换到该套组，并继续使用动作编辑调整。

验收重点：

- App 只通过稳定任务接口或导入包消费结果；
- 用户取消、失败、重试不会破坏现有套组；
- 生成过程产生的临时文件有清理策略；
- 生成任务不泄露 provider 凭据到可分享包。

2026-06-03 阶段进展：

- 控制台桌宠套组面板已新增“安装 Hatch 结果”入口；
- 当前入口只接受 `zpet-hatch package` 产出的 `.zpet`，并复用现有 `PetSuitePackageImporter` / `.zpet` 导入链路；
- 安装成功、重复、取消和失败都沿用保守导入语义：不覆盖现有套组，不自动切换当前桌宠，失败不改变 preferences；
- 安装 / 导入成功反馈已带出新增 suite 名称，用户可以立即确认本次 Hatch 结果安装到了套组库；
- `.zpet` 导入结果已返回低敏感摘要，Hatch 安装成功反馈会展示素材数量和图库项数量，帮助用户理解生成包内容是否完整；
- 重复安装同一个 `.zpet` 时也会保留低敏感摘要，Hatch 入口可提示已有套组名称、素材数量和图库项数量，而不是只给出静态“已存在”反馈；
- 安装 / 导入成功后仍不自动切换当前桌宠，但会把焦点定位到新套组的“切换到此套组”按钮，方便用户确认后继续切换和进入交互蓝图；
- 用户确认切换到刚安装的 Hatch 套组后，控制台会把焦点引导到“交互蓝图”导航入口，方便继续调整动作素材和动作组；
- `.zpet` 打开结果已区分用户取消与空包 / 读取失败，Hatch 安装入口会对无效包给出失败反馈，而不是静默当作取消；
- 导入失败结果已带粗粒度原因，Hatch 安装入口会区分“文件无法读取”和“包内容无效”，引导用户重新打包或重跑 QA / package；
- `.zpet` 安装时 transparent bounds 预计算按缓存处理，预计算或缓存写入失败不会阻断套组安装，运行时仍可后续重新计算；
- 安装 / 导入进行中会禁用两个 `.zpet` 入口，并把触发按钮文案切到“安装中…”或“导入中…”，套组面板同步标记 `aria-busy`，避免用户误以为 Hatch 结果安装没有响应；
- 默认 `.zpet` importer 会在文件打开后、安装前刷新最新 preferences，再把新套组追加到最新状态，降低文件选择期间其他窗口偏好更新被旧快照覆盖的风险；
- 默认 `.zpet` importer 会为安装成功和重复安装记录低敏感 renderer 诊断，只包含 packageId、suite 名称、素材数量和图库项数量，不记录本机文件路径或 manifest 原文；
- Hatch 安装入口会要求 `single-image-suite` 的 17 个 required active slot 都以 package asset ref 出现在 `appearanceRefs` 中；普通“导入套组”仍接受任意合法 `.zpet`；
- Hatch 安装入口会把 required slot 覆盖缺失从普通“包内容无效”中区分出来，提示用户重新运行 QA 和 package，而不是继续安装不完整生成结果；
- 默认 `.zpet` importer 已拆出安装前 review 能力：Hatch 入口会先打开并解析包摘要、required slot 覆盖与可选 `thumbnails/preview.webp`，用户确认后才继续安装；
- 控制台套组面板已新增 Hatch contact sheet review surface，展示包内预览图、suite 名称、素材 / 图库项数量，支持取消不安装；没有 preview 的旧包仍可展示摘要并由用户确认安装；
- 安装前 review 生成的 object URL 会在取消、确认安装或面板卸载时释放，preview 仍不进入 asset store 或 runtime 素材引用；
- `tools/z-pet-tool` 已新增 `zpet-hatch status --json`，把 run folder、QA summary 和可选 package 产物汇总成低敏 `z-pet-hatch-task-snapshot` v1；
- 主应用已新增 `src/hatch/hatch-generation-task.ts`，拥有 Hatch task snapshot / runner contract、required slot profile、失败原因、retry action、package result 和 cleanup policy 的解析与汇总边界；
- App task contract 会保守拒绝未知 snapshot format / version / status / profile，并过滤未知 retry kind；renderer-facing snapshot 不包含 run folder 绝对路径、prompt 原文、provider raw payload、API key、账号密码或 package 文件路径；
- Tauri 已新增低敏 `hatch_task_create` / `hatch_task_get_status` / `hatch_task_execute` / `hatch_task_retry` / `hatch_task_cleanup` adapter，主应用可创建 queued run manifest、读取 task snapshot、执行受限 generate / QA / package 阶段、执行受限 retry 状态修复并清理可再生产物；这些命令不向 renderer 暴露 run dir、package output、provider 凭据或 provider raw payload；
- `src/hatch/hatch-tauri-task-runner.ts` 已把 native create / status / execute / retry / cleanup adapter 接入 `HatchGenerationTaskRunner`，renderer 仍只消费已解析的 App contract；
- App 仍不直接理解 prompt、抠图、QA 规则、provider 私有协议或 `tools/z-pet-tool` run folder；
- Lab 已可创建 queued task 并通过 opaque `taskId` 刷新、retry、cleanup；native execute adapter 已覆盖 generate / QA / package 三个阶段，但完整 sidecar / 本地服务 / 远程队列编排和完整生成过程 UI 尚未接入，后续应在执行方案明确后继续推进。

2026-06-04 阶段进展：

- `tools/z-pet-tool` 已新增 `zpet-hatch generate --run-dir /path/to/run --resume`，会读取 run folder 内的参考图、slot prompt 和 jobs manifest，通过现有 provider client 生成 raw PNG 并写回低敏 job 状态；
- generate 阶段只把 job status、attempts、provider job / asset opaque id、raw 输出相对路径和 repair 建议写入 `jobs.json`，不写入账号密码、API token、prompt 原文、provider raw payload、参考图本机原路径或 run folder 绝对路径；
- `zpet-hatch generate` 凭据来自命令参数或 `ZPET_API_EMAIL` / `ZPET_API_PASSWORD` 环境变量；HTTP provider 默认被拒绝，必须由 CLI `--allow-insecure-http` 或 native 宿主环境 `ZPET_HATCH_ALLOW_INSECURE_HTTP=1` 明确 opt-in；
- `hatch_task_execute` 已允许通过 opaque `taskId` 执行 `generate` / `qa` / `package` 三个阶段；generate 默认调用可配置 `zpet-hatch` CLI，不允许 renderer 传入 run dir、package output、provider 凭据或 HTTP 降级开关；
- native status 在 raw assets 完成后会把 task 推进到 `running` / `background-removal`，为后续接入抠图、归一化和 final asset 导出阶段预留明确状态；
- Lab 的“生成桌宠”表面已接入参考图选择按钮，使用 Tauri dialog 选择 PNG / JPG / WebP 作为 create-only input；
- `hatch_task_create` 已支持 App-owned reference staging：native 校验本机参考图 source path、拒绝 symlink、限制大小、复制到私有 `run/reference/`，并在 `zpet_request.json` 中只记录参考图相对路径、文件名、大小和 SHA-256；
- renderer-facing task snapshot 只返回 reference display name、MIME、size 和 SHA-256，不返回原始 source path、run dir、`file://` 或 provider payload；
- `HatchGenerationTaskRequest` 已区分 create-only reference input 和 snapshot reference summary，避免本机路径成为长期 renderer 状态字段；
- `tools/z-pet-tool` 已新增 `zpet-hatch bgremove --run-dir /path/to/run --resume`，把 raw assets 通过 hatch-aware 背景移除、normalize 和 WebP final export 写入 `transparent/` 与 `final/`；
- bgremove 阶段会写回 `bgremove_attempts`、transparent / final 存在性、final 尺寸 / 格式 / 体积、normalize 策略和低敏 repair 建议，成功后把 job repair 推进到 `qa`；
- `hatch_task_execute` 已允许通过 opaque `taskId` 执行 `bgremove`，native 默认调用 `zpet-hatch bgremove --resume`，renderer 仍不传 run dir 或工具链内部路径；
- App-created task 现在具备 provider generate 与 bgremove/final export 所需的 run manifest 基础；真实 generate 仍依赖 provider 凭据环境 / 配置；
- Lab 的任务表面已新增“继续生成”动作，会按当前 snapshot 阶段顺序调用 `HatchGenerationTaskRunner.executeTask` 执行 `generate -> bgremove -> qa -> package`，遇到 failed 或 needs-review 时停止；
- Lab 编排会从 `background-removal`、`qa` 或 `package` 阶段恢复，不重复执行已经完成的早期阶段，renderer 仍只持有 opaque `taskId` 与低敏 snapshot；
- native `hatch_task_execute(generate)` 已可从现有本机 AI credentials file 读取 Hatch 专用 `hatch-provider:email` / `hatch-provider:password` refs，并只在启动 `zpet-hatch generate` 子进程时注入为 `ZPET_API_EMAIL` / `ZPET_API_PASSWORD`；
- renderer 不传明文账号密码，snapshot / run manifest / jobs / `.zpet` / diagnostics 仍不记录 Hatch provider 凭据；如果本机凭据文件不存在，CLI 仍可使用宿主环境变量 fallback；
- Lab 已提供最小 Hatch provider 凭据配置 UI，可保存 / 清除 `hatch-provider:email` 与 `hatch-provider:password`，只展示配置状态，不回填或渲染明文 password；
- native 已新增 `hatch_task_open_package`，通过 opaque `taskId` 读取 App 私有 task 目录下的 `package.zpet`，只返回 `hatch-package-*` opaque id 和包 bytes，不向 renderer 暴露 package 本机路径；
- renderer 已新增 Hatch task package review opener，把 native 返回的私有包 bytes 复用现有 `.zpet` 安装前 review 解析逻辑，并继续要求 `single-image-suite` 的 required slots 覆盖完整；
- Lab 的 `needs-review` task 结果已显示“审阅安装”动作，可打开生成包摘要、素材 / 图库项数量和 package id，用户确认后复用现有 `PetSuitePackageImporter.importOpenedSuitePackage` 安装为本机套组；
- Lab 安装成功、重复、失败会映射到保守文案与状态提示；安装成功通过 preferences service 写回新套组，仍不自动切换当前桌宠，也不接触 run dir、package output、prompt 原文、provider payload 或 provider 凭据；
- native 已新增并注册 `hatch_task_cancel`，通过 opaque `taskId` 在 App 私有 task 目录写入低敏 cancel marker；status / execute 会把该 marker 解析为 `cancelled` snapshot，renderer 仍不持有 run dir；
- `HatchGenerationTaskRunner.cancelTask` 已接入 Tauri cancel command，Lab 在 queued / running task 上显示“取消生成”，调用取消后继续通过同一 snapshot contract 展示 `cancelled` 状态；
- native executor 已把 `Command.status()` 替换为可轮询 cancel marker 的 spawn / wait loop；取消时会 best-effort kill 当前 CLI 子进程，并让后续 status 返回 cancelled；
- native 已新增 `hatch_task_start_pipeline`，可通过 opaque `taskId` 启动 App 私有后台线程顺序执行 `generate -> bgremove -> qa -> package`，立即返回低敏 snapshot，并用 App 私有 pipeline-state marker 表达当前粗粒度 stage；
- `HatchGenerationTaskRunner.startPipeline` 和 Lab 已优先使用后台 pipeline start；Lab 会通过 `hatch_task_get_status(taskId)` 定时 polling，直到 failed / needs-review / cancelled / completed，再停止 pending 状态；
- 后台 pipeline 仍复用现有 `hatch_task_execute` stage boundary，不向 renderer 暴露 run dir、package output、prompt 原文、provider payload 或 provider 凭据；当前 marker 表达 coarse stage 与低敏 provider polling 计数，不是 provider 原始事件流；
- `zpet-hatch generate` / `bgremove` 已支持 `--cancel-file` 与 `--progress-file`；generate 会在 provider polling 间隔 cooperative 检查取消并写入 provider pending/completed/total 计数，bgremove 会在单张图处理边界检查取消，两者都会写低敏 progress marker；
- native execute 会把 App 私有 cancel marker / progress marker 路径传给 CLI，并由 status adapter 读取 progress marker 合并到 snapshot progress；renderer 仍只看到 stage、slot 计数、provider 计数和短消息；
- 该入口仍不直接理解 prompt、provider payload、背景移除算法、QA 规则、run folder 或 package 本机路径；剩余工作集中在 sidecar 进程形态和完整任务体验稳定。

### Phase 6：动画与 Atlas 探索

只有在单张语义素材套组稳定后，才评估动画路线。

可能新增 profile：

```text
single-image-suite
zpet-animated-suite
codex-style-atlas
```

这一阶段需要先回答：

- 运行时是否消费 spritesheet 或帧序列；
- action group 是否允许绑定多帧素材；
- 动作编辑如何预览和替换动画；
- hit-test、透明边界和缩放如何随动画变化；
- package manifest 如何描述帧序列、帧率和 atlas metadata。

这些问题未稳定前，不应把 atlas 协议提前写进当前 runtime 事实。

## Repair 策略

生成失败时应优先修最小范围：

- 单个 slot 失败，只重试该 slot；
- 抠图失败，只重跑抠图或换背景移除策略；
- QA 尺寸或边界失败，只重跑 normalize / export；
- 绑定错误，只重建 suite manifest；
- 角色一致性严重漂移时，才重做 canonical identity 或整套生成。

`jobs.json` 应记录失败阶段、失败原因、重试次数和建议 repair 动作。

## 与现有长期文档的关系

本路线依赖并应保持兼容：

- `docs/product/桌宠套组产品说明.md`：生成结果应是一只可保存、可切换、可导入导出和可分享的完整桌宠；
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`：`.zpet` 包格式、package asset、installed asset store 和敏感信息边界；
- `docs/architecture/state/pet-suite-gallery-space.done.md`：候选替换素材也属于当前套组图库空间，应随套组导出；
- `docs/navigation/2026-05-25-hatch-pet-skill-pipeline-research.md`：外部 hatch-pet workflow 的调研来源；
- `tools/z-pet-tool/README.md`：当前生图、抠图与导出工具能力。

如果后续实现改变了套组包、图库空间、asset store 或 runtime 消费边界，应同步更新对应 architecture 文档，而不是只更新本路线文档。

## 风险与开放问题

- 生成质量：模型可能出现角色漂移、状态语义错误、手部或道具错误；
- 用户体验：真正“一键”与必要 review 之间需要平衡；
- 版权与合规：用户上传参考图、二创角色和品牌 mascot 需要后续产品策略；
- Provider 抽象：生成后端不应被写死为某个个人内网服务；
- 凭据隔离：API key、账号、token 不得进入 run manifest 的可分享部分或 `.zpet`；
- 性能与耗时：生成多 slot、多候选可能耗时较长，需要任务进度和可取消机制；
- 存储清理：raw 图、透明图、QA 图和最终包需要明确保留与清理策略；
- 视觉 QA：脚本只能校验文件与几何，角色一致性仍需要视觉 review 或更高层 Agent 判断；
- App 接入形态：CLI、Tauri sidecar、本地服务或远程任务队列需要后续单独评估。

## 文档提升计划

当路线稳定或阶段落地后，应按性质回填：

- 产品体验稳定后，新增或更新 `docs/product/` 中的一键生成桌宠产品说明；
- `zpet-hatch` 工具链边界稳定后，新增 `docs/architecture/` 下的 authoring pipeline 或工具链边界文档；
- `.zpet` package 字段或 asset store 行为变化后，更新 `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`；
- 套组图库候选素材规则变化后，更新 `docs/architecture/state/pet-suite-gallery-space.done.md`；
- UI 入口和 review 面板稳定后，更新相关 `docs/design/` 文档。

2026-06-03 回填进展：

- 已新增 `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`，承接当前 CLI authoring pipeline 长期边界；
- App 内一键生成入口尚未落地，因此暂不新增长期产品 / 设计文档，后续 Phase 5 稳定后再回填。

2026-06-04 回填进展：

- 已同步更新 `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md`，补充 App 内 Hatch `.zpet` 消费边界：安装前可展示 contact sheet preview 和套组摘要，用户确认后才导入；
- contact sheet preview 仍是 import review 辅助 payload，不进入 installed asset store，也不进入 runtime 绘制路径；
- `zpet-hatch status --json` 与 `src/hatch/hatch-generation-task.ts` 已落地低敏 task snapshot v1 / App contract，先固定任务状态、失败原因、retry action 和 cleanup policy 的接口形状；
- `src-tauri/src/commands/hatch_tasks.rs` 和 `src/hatch/hatch-tauri-task-runner.ts` 已落地 status adapter，App 可从 native 层读取 snapshot，但不会执行生成；
- `hatch_task_cleanup` 已落地受限临时文件清理，只移除可再生中间产物并返回 cleanup completed snapshot；
- status / cleanup snapshot 已补充由 package 文件元数据派生的 `hatch-package-*` opaque artifact id，renderer-facing contract 不暴露 `.zpet` 本机路径；
- `hatch_task_create` 已落地 App-owned prepare adapter：只在 App local data 下创建 queued run manifest / jobs manifest / prompt placeholder 和可选 staged reference image，并返回低敏 snapshot，不启动 provider、不读取凭据、不执行 QA/package；status / cleanup 已支持用 opaque `taskId` 回到 native task root，renderer 不需要持有 run dir；
- `tools/z-pet-tool` 已新增 `zpet-hatch generate` provider 执行器，能从 run folder 读取参考图 / prompts / jobs，生成 raw assets，并把 provider job / asset opaque id 和低敏失败原因写回 `jobs.json`；
- `tools/z-pet-tool` 已新增 `zpet-hatch bgremove` hatch-aware 背景移除 / normalize / final export 阶段，QA 不再依赖人工补入 `final/` 才能进入完整 CLI 闭环；
- `hatch_task_execute` 已落地最小执行器适配：只允许通过 opaque `taskId` 执行 `generate`、`bgremove`、`qa` 或 `package`，默认调用可配置 `zpet-hatch` CLI，把 package 写入 App 私有 task 目录并继续只返回 snapshot；该命令不允许 renderer 传入 run dir、package output、provider 凭据或 HTTP 降级开关；
- `hatch_task_retry` 已落地受限状态修复：`retry-slot` 重置目标 slot job 并清理 QA 输出，`rerun-qa` 清理 QA 输出，`repackage` 只清理 package preview；该命令不启动 provider、不读取凭据、不直接执行 QA/package；
- `src/lab/app.ts` 已把“生成桌宠”从静态占位推进为可创建 queued task 的 Lab 表面：用户可填写名字、描述和画风，调用 `HatchGenerationTaskRunner.createTask`，并通过 task snapshot 展示状态、刷新、retry 和 cleanup；
- `src/lab/app.ts` 已接入参考图选择，并只在 create request 中临时传入 source path；native snapshot 会回传低敏 reference summary，不把本机路径持久化到 renderer-facing 状态；
- `src/lab/app.ts` 已新增“继续生成”动作，按 `generate -> bgremove -> qa -> package` 顺序调用 `HatchGenerationTaskRunner.executeTask`，并会根据当前 snapshot 从 `background-removal`、`qa` 或 `package` 阶段恢复执行；
- Lab 执行编排仍只消费 opaque `taskId` 和低敏 snapshot，不接触 run dir、package output、provider 凭据、prompt 原文或 provider raw payload；
- `src-tauri/src/commands/hatch_tasks.rs` 已把本机凭据文件中的 Hatch 专用 refs 桥接到 `zpet-hatch generate` 子进程 env；`src/ai/ai-credential-store.ts` 与 `src/ai/ai-tauri-credential-persistence.ts` 的本机凭据 sanitizer 会保留这些 refs，避免后续保存 AI 凭据时误删；
- `src/lab/app.ts` 已接入 Hatch provider 凭据配置表面，通过现有 local credential file driver 保存 / 清除 `hatch-provider:email` 与 `hatch-provider:password`；UI 不把明文 password 回填到输入框，也不把 secret 放进 task snapshot；
- `hatch_task_open_package` 已补齐 App 私有 task package 的读取边界：renderer 只用 opaque `taskId` 请求 package review，native 只回传 `hatch-package-*` id 与 bytes，不回传 `.zpet` 本机路径；
- `src/hatch/hatch-task-package-review.ts` 已把 Hatch task package 转换为共享 `OpenedPetSuitePackageReview`，复用 `.zpet` 解析、required slot 校验和低敏诊断边界；
- `src/lab/app.ts` 已把 needs-review package result 接到安装前 review / import：Lab 可展示生成包摘要并在用户确认后复用 `PetSuitePackageImporter.importOpenedSuitePackage` 写入本机 preferences；
- `hatch_task_cancel` / `HatchGenerationTaskRunner.cancelTask` / Lab “取消生成” 已落地同步执行器下的取消请求闭环；它不暴露路径或凭据，native executor 会在等待 CLI 子进程时轮询 cancel marker，并在取消后 best-effort kill 当前子进程；
- `hatch_task_start_pipeline` / `HatchGenerationTaskRunner.startPipeline` / Lab polling 已落地后台 pipeline 粗粒度执行形态，renderer 仍只通过 opaque `taskId` 与低敏 snapshot 观察任务；
- Lab 的第一屏流程文案已从“真实执行器稍后接入”更新为当前事实：创建本机 queued task 后通过 native 后台执行 generate / bgremove / QA / package，并在 package 后进入安装前审阅；
- 已新增 `docs/product/Hatch一键生成桌宠产品说明.md`，把 Hatch 从“批量素材生产工具”收口为“从名字 / 描述 / 画风 / 参考图生成并安装为本地桌宠套组”的产品能力；
- 已新增 `docs/design/hatch-generation-ui-design.md`，固定 Lab / 控制台内 Hatch 生成入口、低敏任务状态、取消 / 重试 / 清理和安装前 review 的界面边界；
- `docs/product/INDEX.md` 与 `docs/design/INDEX.md` 已补充 Hatch 阅读入口，后续产品或 UI 变化应优先同步这些长期文档；
- `docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md` 已补充执行形态决策：当前继续使用 Tauri native 后台线程 + `zpet-hatch` CLI executor，不立即引入长期驻留 sidecar；后续 sidecar 只能替换 executor 位置，不能改变 renderer-facing snapshot / package review contract；
- App-created run manifest 的 provider id 已从 `pending-sidecar` 收口为 `app-native-cli`，避免把当前执行形态误标为已接入 sidecar。

## 历史建议（2026-06，已被 skill-first 路线替代）

Phase 1-4 的 CLI authoring package 闭环、工具侧 provider raw asset generate / bgremove 阶段，以及 Phase 5 中“导入 / 安装 Hatch 结果并在安装前审阅 contact sheet”的 App 消费闭环已经落地。Lab 也已经可以创建 queued task，通过既有 native execute boundary 顺序推进 `generate -> bgremove -> qa -> package`，并把 `needs-review` package result 打开为安装前 review，用户确认后复用现有 `.zpet` importer 安装为本机套组。Generate 阶段已经能从本机凭据文件的 Hatch 专用 refs 获取账号密码并只注入子进程 env，Lab 也能保存 / 清除这组 Hatch provider 凭据。

下一步不宜继续把 prompt、QA 或 provider 细节塞进主应用。低敏 task snapshot v1、native create/status/execute/start-pipeline/retry/open-package/cancel adapter、受限 cleanup adapter、native Hatch credential bridge、Lab 凭据配置、Lab 阶段编排、Lab review-to-import、后台粗粒度 polling、CLI cooperative cancellation、native 子进程 best-effort kill、低敏 progress marker、provider polling 计数、产品 / 设计文档回填以及执行形态决策已经固定 App 生成任务创建 / 读取 / generate-bgremove-QA-package 执行 / 重试状态修复 / 安装确认 / 取消请求 / 清理边界。

当前不建议立即新增长期驻留 sidecar 服务。现有 native 后台线程 + CLI executor 已覆盖当前 Lab 体验需要，下一阶段更适合在这条边界上继续打磨任务体验：

```text
background task execution shape (native + CLI executor)
  -> generate through existing hatch_task_execute boundary
  -> bgremove through existing hatch_task_execute boundary
  -> qa
  -> package
  -> emits z-pet-hatch-task-snapshot v1
  -> shows needs-review package result in Lab
  -> opens existing package review / import flow
  -> maps retry action to slot / QA / package repair
  -> keeps returning opaque package artifact id to App
  -> keeps cleanup policy behind the existing hatch_task_cleanup boundary
```

如果后续确实要引入 sidecar，它应放在 `HatchTaskExecutor` / native command 后面，只替换 executor 的执行位置；App 侧仍只消费 `.zpet` / import-ready bundle 或 `z-pet-hatch-task-snapshot` v1。Renderer-facing result 和诊断不得暴露 `tools/z-pet-tool` 内部脚本、run 目录结构、provider 凭据、prompt 原文或 provider raw payload。
