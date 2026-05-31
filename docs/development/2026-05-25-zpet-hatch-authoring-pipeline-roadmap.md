# Z-Pet Hatch Authoring Pipeline Roadmap

> 状态：active planning
> 创建日期：2026-05-25
> 来源：`docs/navigation/2026-05-25-hatch-pet-skill-pipeline-research.md`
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
- `src/pet-runtime.ts` 或 `src/pet-image-manager.ts` 直接依赖 `tools/z-pet-tool`；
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

## 当前推进状态

- 2026-05-29：已在 `tools/z-pet-tool` 新增 `zpet-hatch prepare` Phase 1 骨架，创建 run folder、`zpet_request.json` 与 `jobs.json`，默认对齐主应用当前 `PetVisualSlot` 列表，并通过 `uv run pytest` 验证工具链测试。
- 2026-05-29：继续推进 Phase 2，`prepare` 会把 slot profile 映射到内置 prompt bundle，写入 `prompts/<slot>.txt` 与 job-level `prompt_path`；新增 `zpet-hatch coverage --run-dir ...` 输出 `qa/slot-coverage.json`，用于检查 required slot、prompt mapping 与 final asset 覆盖。
- 当前仍不执行实际生图、抠图、contact sheet 或 `.zpet` 打包；默认 profile 中 `rest-looking` 对应的 `休息态-张望` 在当前内置 prompt bundle 中缺失，已由 coverage report 暴露为 `prompt_missing_slots`。

## 分阶段计划

### Phase 1：Run Folder 与 Manifest（in progress）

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

- 已完成：run 记录不包含 API key、token 或本机敏感信息；
- 已完成：目标 slot profile、参考图 metadata、输出策略和 provider 配置可追溯；
- 已完成：生成 `jobs.json`，每个 slot / repeat candidate 有 planned 状态、raw / transparent / final 相对路径、active binding candidate 与 gallery candidate 标记；
- 待后续：在实际生成 / QA / package 命令中消费 job 状态，实现真正的 resume 和局部 repair；
- 待后续：将个人路径默认值与通用工作流配置继续分离到更完整的 pipeline 配置层。

### Phase 2：Slot Profile 与 Prompt Mapping

建立 prompt 组到 `PetVisualSlot` / action group 语义的映射。

建议能力：

- 支持默认 slot profile；
- 支持配置 prompt 标题与 slot id 的映射；
- 区分 active binding 与 gallery candidate；
- 允许某些 slot 标记为 required / optional；
- 生成 slot coverage report。

验收重点：

- 已完成：默认 `single-image-suite` profile 成为 `zpet_request.json` 中的可追溯事实源；
- 已完成：支持 `--profile-file` / `--prompt-file` 覆盖，用 JSON profile 显式声明 slot、prompt title、required / optional、state group、active binding 与 gallery candidate；
- 已完成：`prepare` 复用现有 prompt bundle parser，把匹配到的 prompt 写入 `prompts/<slot>.txt`，并在 profile slots 与 jobs 中记录 `prompt_path`；
- 已完成：`coverage` 命令生成 `qa/slot-coverage.json`，列出 required slot 覆盖、缺失 prompt、未使用 prompt、每个 slot 的 planned / raw / transparent / final 计数；
- 待后续：补齐默认 prompt bundle 中 `rest-looking -> 休息态-张望` 的 prompt，或调整默认 profile；
- 待后续：在实际生成命令中消费 `prompt_path` 和 job 状态，替代旧的扁平中文文件名人工检查；
- 待后续：历史角色特例脚本逐步迁移为 profile 或示例配置。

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

## 当前建议

下一步建议从 Phase 1 到 Phase 3 做一个最小闭环：

```text
prepare run
  -> 根据默认 slot profile 组织 jobs
  -> 复用现有 zpet-generate / bgremove 能力产生透明素材
  -> 输出 contact sheet、slot coverage 和 run summary
```

这个闭环先不改主应用 runtime，也不要求立刻接入 App UI。等工具链能稳定产出一套可检查素材后，再推进 `.zpet` package builder 和应用内入口。
