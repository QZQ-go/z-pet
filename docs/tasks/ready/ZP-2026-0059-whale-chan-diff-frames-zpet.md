ID: ZP-2026-0059
Kind: feature
Priority: P2
Title: 鲸鱼娘差分帧素材生产与 .zpet v2 打包（WebView 播放）
Owner: qzq
Created: 2026-09-21
Updated: 2026-09-21
Scope: assets / suite-packaging
Parent: -
Children: -
Depends-On: -
Related: ZP-2026-0008（动画双会话总计划，动画路线已归档）；ZP-2026-0005（zpet v1 格式）

# 鲸鱼娘差分帧素材生产与 .zpet v2 打包（WebView 播放）

## 当前交接摘要

任务书已按仓库任务规范建立，执行会话从「背景与当前事实」开始读，按「计划分步交付」执行。播放目标限定 **WebView 模式**（`npm run dev:pet`），不涉及 DComp 与运动转译层。

## 目标

为鲸鱼娘桌宠套组生产差分帧素材（在现有 18 张静态帧基础上，为优先状态各补 2 帧差分），按 zpet v1 原生格式重新打包为 `鲸鱼娘.v2.zpet`：差分帧接入动作组素材池（material pool），各动作组绑定运行时效果预设动作，使导入后在 WebView 模式下呈现「状态激活换帧变体 + 单帧效果运动」的可感知动作表现。

## 背景与当前事实

执行前请先核对以下事实仍成立（以代码为准）：

**现状问题**：根目录 `鲸鱼娘.zpet`（2026-08-29，10.4MB）导入后每个状态只有一张静态图，manifest 中 17 个动作组 `selectedAppliedActionId` 全为 `null`、`actionGroupMaterialPools` 为 0，因此除应用全局待机呼吸/摇摆外无状态专属动作。

**运行时原生机制**（当前 main，WebView 播放路径，本任务可用的三个原生通道）：

1. 全局待机驱动：`src/runtime/pet-idle-animation-driver.ts`，对任何宠物生效（呼吸 4.8s 周期 ±4px、摇摆 5.6s 周期 ±1.6°、缩放 1.8%），无需素材，非本任务内容。
2. 效果预设动作：`src/runtime/pet-applied-actions.ts` + `pet-motion-contract.ts`，在**单帧图上**施加变换/旋转/裁剪/滤镜运动（translate-y-bob、scale-pulse、micro-tilt 等 8 种预设组合成的模板）。套组经 `suite.actionEditorActionGroupSettings[slot].selectedAppliedActionId` 绑定运行时注册模板 ID（`pet-suite-package-manifest.ts:373` 会保留该字段）。可用模板 ID 见 `pet-action-template-catalog.ts` 的 `RUNTIME_REGISTERED_ACTION_IDS`（soft-breath、paw-tap、stretch-pop、sleepy-float、drowsy-drop、peek-out、double-take、thinking-tilt、smug-tilt、stumble-bounce、notice-pop、follow-look、edge-peek、panic-shake、expression-pop、expression-*-pop 系列）。绑空或绑无效 ID 时运行时回退到各状态默认模板，不会报错。
3. 动作组素材池：`src/runtime/pet-runtime.ts` 的 `selectRuntimeMaterialForActionGroup`——动作组每次激活时从启用素材中洗牌袋抽取一帧展示（抽完重置、避免连续重复）。套组经 `suite.actionGroupMaterialPools` 携带（`{actionGroupId, coverAssetRef, materialRefs:[{assetRef:{type:'package',assetId},enabled,label}]}`，见 `pet-preferences-types.ts:75` 与 `pet-suite-package-manifest.ts:62`）。**这是差分帧的原生落点**：注意它是「每次激活随机换帧」的变体机制，不是状态内连续逐帧播放；当前 main 运行时没有状态内逐帧播放能力，本任务不引入该代码。

**参照物**：内置小Z 每个状态有 2~3 帧（`src/asset-store/pet-bundled-assets.ts` 中 `*-2.webp`/`*-3.webp` 注册为系统画廊项），效果动作的观感基准以小Z 为准。

**素材与工具入口**：

- 原打包 spec：`local/zpet-unpack/whale-spec.json`（上次打包的完整输入，含 18 assets/17 动作组/画廊映射，v2 在其基础上扩展）。
- 套组源素材：`artifacts/character-suite-generator/whale-chan-full-suite/`（`slots/` 各槽位原图、`suite/` 合成套组、`qa/` 验收记录）。
- 打包器：`local/build-zpet-package.py`（输入 spec JSON 产出 zpet v1；当前**不输出** materialPools 与 action settings，需扩展）。打包限制：单 asset ≤8MB、合计 ≤64MB、assets ≤128、manifest ≤256KB、包 ≤80MB；最终权威校验是应用内 `parsePetSuitePackageArchive`（以导入成功为准）。
- 生图管线：`.agents/skills/openrouter-icu-image`（端点 tokenadvent.com/v1）；差分帧定案手法=**以原帧为底局部编辑+羽化贴回**（静态区 MAE 0.02，禁止全图重生成，否则帧间身份漂移）；抠图定案=isnet v4（RGB 取原图+下肢带补 alpha+限域孔洞填充）。
- 记账纪律：每次生图 API 调用逐笔记 `api-call-ledger.jsonl`，回执必报累计花费与余额。

## 计划分步交付

**步骤 0 — 基线确认**：`npm run dev:pet`（WebView 模式）导入现有 `鲸鱼娘.zpet`，记录各状态实际表现（是否有默认模板运动、换图是否正常），作为 v2 对照基线。

**步骤 1 — 打包器扩展**：扩展 `local/build-zpet-package.py`，spec 新增可选字段 `material_pools`（`[[actionGroupId, coverAssetId, [[assetId, enabled, label], ...]], ...]`）与 `action_settings`（`{slot: appliedActionId}`），输出到 manifest 对应位置；沿用现有镜像校验规则。用旧 spec 回归验证不改变既有输出语义。

**步骤 2 — 差分帧生产（分批，每批 QA 通过再开下一批）**：

- 批 1（P0，最高可见度）：`idle`、`working`、`working-research`（后者现为画廊项，可顺带升格）。每状态补 2 帧差分（含原帧共 3 帧）。
- 批 2（P1）：`rest-phone`、`rest-tiptoe`、`rest-popsicle`、`feedback-head-pat`、`feedback-shy`、`feedback-phone-call`、`feedback-thinking`。
- 批 3（P2，额度允许再做）：`expression` 全系（expression、singing、crying、angry、happy、sleepy、smug、confused、star-eyes）与 `trigger-wave`、`trigger-reminder`。
- 每帧 QA：身份一致性（对照套组参考图）、透明通道完整、与原帧静态区对齐（羽化贴回后抽查 MAE）、尺寸与原帧一致。

**步骤 3 — 打包与自验**：基于 `whale-spec.json` 写 v2 spec（assets 增补 `<slot>-f2`/`-f3`、画廊项同步注册、material pools 接线、action settings 绑定推荐模板），产出 `鲸鱼娘.v2.zpet`；用应用导入解析作为权威校验。

**步骤 4 — WebView 实机验收**：`npm run dev:pet` 导入 v2 包，对照验收标准逐项确认。

**步骤 5 — 收尾**：回填本任务证据与回执；长期事实（如「zpet 可携带素材池/动作绑定」的实测结论）按需回填 architecture 文档；任务移 verifying/done。

## 效果预设绑定推荐映射

| 动作组 | 推荐模板 ID |
| --- | --- |
| idle | soft-breath |
| working | stumble-bounce |
| rest-phone | paw-tap |
| rest-tiptoe | stretch-pop |
| rest-popsicle | sleepy-float |
| feedback-head-pat | peek-out |
| feedback-shy | smug-tilt |
| feedback-phone-call | double-take |
| feedback-thinking | thinking-tilt |
| expression / expression-* | expression-pop / expression-<名>-pop |

## 验收标准

1. `npm test`、`npm run build`、`npm run docs:check` 通过（打包器改动部分）。
2. `鲸鱼娘.v2.zpet` 通过应用内 `parsePetSuitePackageArchive` 导入解析，无警告。
3. WebView 模式（`npm run dev:pet`）实机：批 1 三个状态反复激活出现不同帧变体；各绑定状态有效果预设运动；摸头等反馈换图正常；与步骤 0 基线对比动作感明显提升。
4. API 记账完整：回执含每批调用次数、累计花费与余额。
5. 包体合规：满足打包器全部尺寸/数量限制。

## 非目标、风险与回滚

- 非目标：DComp 模式与运动转译层；运行时状态内逐帧播放代码；套组既有 18 帧的重绘；其他角色套组。
- 风险：差分帧身份漂移 → 该帧以原帧为底重做，不得全图重生成；包体超 64MB → 差分帧转 WebP 或减少批 3；API 额度紧张 → 批 2/3 可裁剪，批 1 为最低交付。
- 回滚：继续使用旧 `鲸鱼娘.zpet`；打包器扩展为纯新增字段，不影响既有 spec。

## 证据与回执

（执行会话填写：批次 QA 记录、记账累计、打包输出 JSON、导入验证结果、步骤 0/4 观察结论。普通截图不入 Git，按仓库 material 规则处理。）
