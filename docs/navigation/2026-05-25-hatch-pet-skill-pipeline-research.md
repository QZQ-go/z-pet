# Hatch Pet Skill 素材流水线调研

> 类型：navigation research report
> 调查日期：2026-05-25
> 适用范围：评估 OpenAI `hatch-pet` skill 对 `z-pet` 桌宠素材生产工具链的借鉴价值
> 状态：research

## 结论摘要

OpenAI `hatch-pet` 的核心价值不在于某个神奇 prompt，而在于把“Agent 生成全套桌宠素材”拆成了一条可控生产线：

```text
用户概念 / 品牌 / 参考图
  -> skill 编排
  -> run folder
  -> pet_request.json
  -> imagegen-jobs.json
  -> base pet
  -> 逐状态 row strip
  -> 确定性切帧 / 透明化 / atlas 合成
  -> deterministic validation
  -> contact sheet + motion preview visual QA
  -> package
```

这条生产线最值得 `z-pet` 借鉴的是：**让 AI 负责画“同一角色的多姿势条带”，让脚本负责几何、透明、校验、打包和可恢复记录。**

本项目现有 `tools/z-pet-tool` 已经有两块基础能力：

- `zpet-generate`：按角色参考图和 prompt 组批量调用 qzq-aigc-platform 生成原始 PNG；
- `bgremove` / `bgremove-pet-export`：批量抠图、缩放并导出 PNG / WebP。

但它目前更像“素材池生产工具”，还不是 `hatch-pet` 那种“从用户输入到可安装桌宠套组”的 agentic workflow。主要缺口在于：没有 run manifest、没有标准状态协议、没有 row / slot 几何约束、没有自动 QA 报告、没有把输出直接整理成 `.zpet` / suite gallery / action group bindings 的确定性打包步骤。

## Hatch Pet 的关键设计

### 1. Skill 负责流程约束，而不是只写 Prompt

`hatch-pet/SKILL.md` 明确规定了用户输入推断、品牌发现、视觉生成、worker 分工、manifest 更新、确定性脚本、QA、修复和清理。Agent 的自由度被放在“挑图、判断、修复”上，而不是让它临时发明文件结构。

它的每次生成都会先创建 run folder，主要中间文件包括：

```text
run/
  pet_request.json
  imagegen-jobs.json
  prompts/
  references/
  decoded/
  frames/
  final/
  qa/
```

`pet_request.json` 保存本次宠物身份、描述、atlas 规格、状态行、参考图、chroma key、风格和品牌线索。`imagegen-jobs.json` 保存每个视觉任务的 prompt、依赖、输入图、输出路径和派生策略。

这点对 `z-pet` 很重要：我们现在的 `tools/z-pet-tool` 虽然会写 generation `manifest.json`，但它记录的是 API job / asset / output path；还没有记录“这一套素材的目标状态协议、槽位绑定计划、QA 结果、是否可继续 resume / repair”。

### 2. 固定素材协议降低运行时复杂度

Codex custom pet 采用固定 atlas：

```text
1536x1872
8 columns x 9 rows
192x208 per cell
transparent background
unused cells fully transparent
```

9 行状态为：

- `idle`
- `running-right`
- `running-left`
- `waving`
- `jumping`
- `failed`
- `waiting`
- `running`
- `review`

这套协议和 `z-pet` 当前 `PetVisualSlot` 不同。本项目当前槽位更偏陪伴动作和表情：

- `idle`
- `working`
- `rest-phone`
- `rest-tiptoe`
- `rest-popsicle`
- `rest-looking`
- `feedback-head-pat`
- `feedback-shy`
- `feedback-phone-call`
- `expression*`

因此不建议直接复制 Codex 的 9 行状态作为运行时事实。更适合借鉴的是“固定协议 + 有限槽位 + 确定性打包”的方法。

对于 `z-pet`，短期更合理的协议可以是：

```text
suite authoring pack
  identity / persona
  gallery candidates
  slot assets:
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

长期如果 `z-pet` 要支持动画 spritesheet，再考虑引入类似 atlas 行协议；但当前运行时和动作编辑主要消费单张语义素材，因此第一步不必强行 atlas 化。

### 3. 生成 base pet，再生成状态条带

`hatch-pet` 不要求模型直接输出最终 atlas。它先生成 `base`，作为角色身份基准；之后每个状态生成一个横向 strip。每个 row job 都附带：

- canonical base reference；
- 对应状态的 layout guide；
- 用户参考图；
- state-specific prompt；
- retry prompt。

这能缓解 AI 常见问题：

- 每个状态长得不像同一角色；
- 帧数、位置、比例不稳定；
- 透明背景和格子不可靠；
- 某些状态语义混淆。

`z-pet-tool` 现在的 `zpet-generate` 是“角色图 + prompt 组 -> 多张 PNG”，没有 canonical base 和 layout guide 的硬约束。如果要让 Agent 在短时间内生成“整套桌宠”，建议补一层 `zpet-hatch` 之类的 workflow：

```text
reference image or text
  -> choose suite slot list
  -> generate / select canonical identity
  -> generate N candidates per slot
  -> background removal
  -> normalize size / transparent bounds
  -> QA and select
  -> build suite package
```

### 4. Chroma key 与透明化由脚本兜底

`hatch-pet` 让生图输出纯色 chroma-key 背景，再用 `extract_strip_frames.py` 去背景、提取组件、居中缩放到 `192x208` cell。它还会自动选择与参考图颜色距离较远的 chroma key，避免把角色身上的颜色误抠掉。

本项目现有 `bgremove` 使用 `rembg` / `isnet-anime`，适合角色图和二次元图。两种路线可以互补：

- 对普通单张角色素材，继续用 `rembg`；
- 对未来 strip / atlas 生产，借鉴 chroma-key，减少模型分割不稳定性；
- 对所有最终素材，都应增加透明像素 residue、边缘、尺寸、透明 bounds 的确定性检查。

### 5. QA 分成 deterministic 和 visual 两层

`hatch-pet` 的确定性 QA 包括：

- atlas 尺寸；
- 格子数量；
- 每行帧数；
- unused cells 全透明；
- 透明像素 RGB residue；
- frame 是否过空；
- 边缘是否有非透明像素；
- chroma-key 相近残留；
- 尺寸离群；
- extraction method 是否降级。

然后它还生成：

- `qa/contact-sheet.png`
- `qa/previews/*.gif`
- `qa/review.json`
- `final/validation.json`
- `qa/run-summary.json`

最后用视觉 QA worker 看 contact sheet 和 GIF。也就是说，脚本只能证明“几何和文件没坏”，视觉 worker 负责判断“它是不是同一只宠物、状态是否像、动画是否跳”。

`z-pet-tool` 当前缺少这类 QA 产物。对我们来说，即使第一阶段仍是单张素材，也可以先做：

- 每张图是否有 alpha；
- 是否接近全透明或全不透明；
- 透明 bounds 是否过大 / 过小 / 贴边；
- 文件尺寸、格式、体积；
- contact sheet；
- suite slot coverage report；
- 缺失槽位 / 多余素材 / 候选素材清单；
- Agent 视觉 QA 记录。

这会显著提升“短时间生成全套素材”的可验收性。

### 6. Repair 优先修最小范围

`hatch-pet` 的修复策略是：

1. 单帧；
2. 单行；
3. 最后才重做整套。

它还把 extraction-induced popping 和源图语义错误区分开：如果 strip 本身稳定，只是切帧导致跳动，就切换 `stable-slots` 重新跑确定性管线，而不是浪费一次生图。

`z-pet` 后续做素材生成 skill 时，也应保留 repair 粒度：

- 单个 slot 失败，只重新生成该 slot；
- 抠图失败，只重跑抠图或换 chroma key；
- 绑定错误，只重建 suite manifest；
- identity drift 严重时才重做 canonical identity。

### 7. 子代理分工值得借鉴，但要适配本项目权限边界

`hatch-pet` 推荐轻量 worker：

- brand discovery worker；
- base image worker；
- row image worker；
- final visual QA worker。

Parent agent 负责 manifest、复制输出、确定性脚本、打包和清理。这种分工好处是图像 payload 不会全部塞进主线程，且每个 worker 的责任很窄。

`z-pet` 可以借鉴这个组织方式，但要注意项目边界：

- 生成工具应继续留在 `tools/z-pet-tool` 子模块；
- Tauri runtime 不应直接调用生图 API；
- credentials 不进 manifest / `.zpet`；
- 最终运行时只消费 installed asset store、suite refs 和 `.zpet` package。

## 与 z-pet-tool 的现状对比

### 已有能力

`tools/z-pet-tool` 当前已经具备：

- `uv run zpet-generate`：读取 prompt 母版 / prompt 组、角色 JPG，调用 HTTP API 生成 PNG；
- `--dry-run`、`--resume`、flat / nested output；
- 通过环境变量或命令行传入 API 凭据；
- HTTP 安全检查，默认不在非 dry-run 发送明文 HTTP 凭据，除非显式允许；
- 输出相对路径化的 generation manifest；
- `uv run bgremove`：单图或目录批量抠图；
- `uv run bgremove-pet-export`：把原始 PNG 批量导出透明 WebP；
- `scripts/generate_xiaoz_assets.py`：按动作维度补齐小 Z 默认素材，跳过已有图、失败重试、写日志和 summary。

当前默认 prompt bundle 覆盖的动作 / 状态大体已经接近主应用槽位，例如工作态、休息态、触发态和表情组。但这些名称仍是中文标题和文件名，不是主应用可直接消费的 `PetVisualSlot` / action group id。

这些能力已经覆盖了“批量生成候选素材”和“批量透明导出”。

### 主要缺口

和 `hatch-pet` 相比，缺口主要在 workflow 和验收层：

1. **没有 suite run folder 标准。** 当前输出目录就是原图目录或导出目录，缺少 `pet_request.json` / `jobs.json` / `qa/` / `final/` 这种可恢复结构。
2. **没有目标槽位协议。** Prompt 组来自外部 Markdown，能生很多图，但工具本身不知道哪些是必需槽位、哪些是候选素材、哪些绑定到 `PetVisualSlot`。
3. **没有 canonical identity。** 每个 prompt 直接用角色图生成，缺少“选定 base 作为后续所有状态视觉事实”的步骤。
4. **没有 layout / geometry guide。** 单张素材还好，未来如果做动画或动作帧，会缺少稳定切帧约束。
5. **没有 QA contact sheet / report。** 目前生成后需要人到文件夹里挑；Agent 不容易用结构化方式判断“全套是否完成”。
6. **没有 `.zpet` package builder。** 当前工具生成的是素材文件，不会直接产出可导入套组包或 suite manifest。
7. **没有 repair manifest。** `--resume` 只跳过已有输出，不记录“这个 slot 因为什么失败、下次该重试哪一步”。
8. **个人生产路径和通用 skill 边界还没分开。** 小 Z 专用脚本默认路径绑定个人 Obsidian / Pictures / QNAS 目录，并带有本机测试账号默认值；这对个人生产方便，但不适合作为可复用 agent skill 的默认行为。（2026-09-02 已处理：`scripts/generate_xiaoz_assets.py` 与个人路径 / 账号默认值已从共享工具链移出，迁至完全私有的个人 skill 仓库；通用 CLI 保持参数化并使用 `ZPET_API_*` 环境变量凭据。）
9. **没有 AppData asset-store 元数据桥。** 主应用导入用户素材后会进入 installed asset store，并可预计算 transparent bounds；工具侧当前只导出图片文件，没有同步生成可被主应用直接采用的素材安装计划或透明几何 metadata。

## 可借鉴的落地路线

### Phase 1：给 z-pet-tool 增加 Hatch Run 概念

新增一个工具命令，例如：

```bash
uv run zpet-hatch prepare \
  --pet-name "小Z" \
  --reference "/path/to/ref.jpg" \
  --output-dir "/path/to/run" \
  --style "Q版动漫"
```

产出：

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

`zpet_request.json` 记录：

- pet id / name / description；
- 目标 slot set；
- prompt template；
- reference image metadata；
- output policy；
- generation backend；
- package target。

`jobs.json` 记录每个 slot 的生成候选数量、依赖、状态、输出路径和失败信息。

### Phase 2：把 Prompt 组映射到 PetVisualSlot

建立一个明确映射表，不再只靠文件名人工理解：

```json
{
  "idle": ["静息", "默认"],
  "working": ["工作态"],
  "rest-phone": ["休息态-玩手机"],
  "feedback-shy": ["触发态-害羞"],
  "expression-angry": ["表情-生气"]
}
```

这层最好做成可配置，而不是写死甘雨 / 流萤 / 小 Z 的导入脚本。现有 `pet-ganyu-suite-import.ts` 和 `pet-firefly-suite-import.ts` 中的 `SLOT_FILE_NAMES` 可以视为历史特例，后续工具链应把这类绑定前移到 run manifest 或 suite manifest 生成阶段。

映射结果还应区分两类输出：

- active binding：真正写入 `appearanceRefs` 或 action group `assetRef` 的素材；
- gallery candidate：不一定当前启用，但应随套组导出，供用户后续在当前套组图库里替换。

### Phase 3：增加透明素材 QA 与 Contact Sheet

先不做动画 atlas，也可以做单张素材 QA：

```bash
uv run zpet-hatch qa --run-dir /path/to/run
```

产出：

```text
qa/contact-sheet.png
qa/asset-review.json
qa/slot-coverage.json
qa/run-summary.json
```

检查项：

- 必需 slot 是否齐全；
- 每个最终素材是否是 PNG / WebP；
- 是否有 alpha；
- 是否近似全透明 / 全不透明；
- transparent bounds 是否贴边；
- 长边是否超过运行时建议尺寸；
- 文件体积是否异常；
- 原始候选和最终选择是否可追溯。

### Phase 4：生成 `.zpet` 或 import-ready bundle

在工具链最后增加：

```bash
uv run zpet-hatch package --run-dir /path/to/run --output 小Z.zpet
```

这一步应输出与当前 package 架构兼容的内容：

```text
manifest.json
assets/*.webp
thumbnails/preview.webp
```

Manifest 应填充：

- suite name；
- `appearanceRefs`；
- `actionGroups` / created action groups；
- `galleryItems`；
- package assets metadata；
- 可选 `aiPersona` 非敏感配置。

注意：这一步仍属于 tools 子模块的 authoring 输出，不应让 `src/pet-runtime.ts` 或 `src/pet-image-manager.ts` 直接依赖 tools。

### Phase 5：再考虑动画 / atlas

如果后续要做更像 Codex Pets 的动画桌宠，可以在 `zpet-hatch` 中追加 atlas profile：

```text
profile: single-image-suite
profile: codex-style-atlas
profile: zpet-animated-suite
```

但这需要先决定 `z-pet` 运行时是否消费 spritesheet、每个动作组是否允许帧序列、hit-test 如何跟随动画，以及动作编辑如何展示动画素材。不要在当前单张素材链路还没自动化前过早绑定 atlas。

## 对产品和架构的建议

### 最值得马上借鉴

1. **run manifest 化。** 每次素材生产都应有可恢复、可 QA、可打包的 run 记录。
2. **slot coverage。** Agent 生成“全套素材”时，必须知道全套是什么，不应只看文件夹里有没有很多图。
3. **contact sheet。** 让人和 Agent 都能快速扫整套角色一致性。
4. **deterministic QA。** 先把 alpha、尺寸、透明边界、缺失槽位这些硬错误自动抓出来。
5. **package builder。** 目标不应只是“生成一堆 WebP”，而是“生成一个可导入、可分享、带 gallery candidates 的套组”。

### 需要谨慎借鉴

- Codex 的 `idle/running/waiting/review/failed` 状态语义不等于 `z-pet` 的陪伴动作语义；
- Codex 的 atlas 固定规格适合它的 overlay 状态宠物，但不一定适合当前 `z-pet` 单张动作组模型；
- `running-left` 镜像策略只适合方向移动行，不应泛化到表情、反馈和休息动作；
- brand discovery 对品牌 mascot 有用，但普通二创角色 / 用户自定义角色不一定需要联网调研；
- chroma-key 适合 strip / atlas，普通二次元透明抠图仍可继续用 `rembg`。

## 推荐下一步

建议先做一份 `zpet-hatch` 设计草案，范围控制在“单张语义素材套组”：

- 输入：角色参考图、套组名、目标 slot profile、prompt bundle；
- 输出：run folder、透明 WebP、QA contact sheet、slot coverage report、`.zpet` package；
- 不改运行时；
- 不引入动画 atlas；
- 不把生图 API 凭据写进任何导出物。
- 把小 Z / 甘雨 / 流萤这类个人或历史导入脚本逐步降级为 profile 配置或迁移示例，而不是继续把角色特例写进主流程。

这条路线能最大化复用现有 `z-pet-tool`，又能把 `hatch-pet` 最有价值的 agentic workflow 借过来：让 Agent 真正管理一条可恢复、可检查、可交付的桌宠素材生产线，而不是只帮用户批量发图。

## 参考来源

- 本地已安装 skill：`/Users/qzq/.codex/vendor_imports/skills/skills/.curated/hatch-pet/SKILL.md`
- Hatch Pet contract：`/Users/qzq/.codex/vendor_imports/skills/skills/.curated/hatch-pet/references/codex-pet-contract.md`
- Hatch Pet animation rows：`/Users/qzq/.codex/vendor_imports/skills/skills/.curated/hatch-pet/references/animation-rows.md`
- Hatch Pet QA rubric：`/Users/qzq/.codex/vendor_imports/skills/skills/.curated/hatch-pet/references/qa-rubric.md`
- Hatch Pet scripts：`/Users/qzq/.codex/vendor_imports/skills/skills/.curated/hatch-pet/scripts/`
- 本项目工具链：`tools/z-pet-tool/README.md`
- 本项目套组与图库边界：`docs/product/桌宠套组产品说明.md`、`docs/architecture/state/pet-suite-gallery-space.done.md`、`docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
