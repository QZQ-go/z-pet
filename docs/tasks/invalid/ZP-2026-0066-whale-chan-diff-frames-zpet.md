ID: ZP-2026-0066
Kind: feature
Priority: P2
Title: 鲸鱼娘差分帧素材生产与 .zpet v2 打包（WebView 播放）
Owner: qzq
Created: 2026-09-21
Updated: 2026-11-01
Scope: assets / suite-packaging
Parent: -
Children: -
Depends-On: -
Related: ZP-2026-0008（动画双会话总计划，动画路线已归档）；ZP-2026-0005（zpet v1 格式）

# 鲸鱼娘差分帧素材生产与 .zpet v2 打包（WebView 播放）

> 当前判断：目标取消（前提已证伪），未生产任何差分帧即归档（2026-11-01）。原计划面向 2026-08-29 的 18 帧旧鲸鱼娘套组；维护者其后重做了鲸鱼娘桌宠（套组 1.5.0），该套组本身已换用 `actionGroupsV2` 内联素材池，本任务的重打包与分批补帧路线不再适用。原因与重启条件见文末「归档记录（2026-11-01）」。

## 当前交接摘要

2026-09-22 整合更正：本任务原分配 ID `ZP-2026-0059`，与 `main` 上已完成的 ZP-2026-0059（拆除主窗口内嵌设置面板残留路径）撞号；按 `docs/tasks/README.md` 的规则改分配为 `ZP-2026-0066`，仓库内正文与索引引用同步更新，原始提交信息不改写。

提交交接与详细技术说明见[鲸鱼娘套组素材隔离与预设绑定修复报告](../../material/reports/whale-suite-material-binding-fix-handoff-2026-09-21.md)，集中包含全部修改、立即生效的机制、6 项 ops 失败明细、提交文件范围及被忽略的本机产物边界。

当前用户授权范围收窄为第 2 层：现有鲸鱼娘素材绑定效果预设，并修复导入、切换、加入动作组时的套组素材隔离。第 3 层差分帧生产暂不启动。播放目标限定 **WebView 模式**（`npm run dev:pet`），不涉及 DComp 与运动转译层。原差分生产目标与批次保留为后续范围；本轮绑定与隔离修复已于 2026-09-21 通过用户实机验收（含"加入素材"操作）。

2026-09-21 补充：工作区中已出现 `鲸鱼娘.v2.zpet`（约 10.4MB），疑似另一会话已执行过打包步骤；该文件与旧包均已收纳至 `local/packages/`。执行会话开工前先核对该文件是否为本任务产物、完成了哪些步骤，避免重复生产。

## 目标

为鲸鱼娘桌宠套组生产差分帧素材（在现有 18 张静态帧基础上，为优先状态各补 2 帧差分），按 zpet v1 原生格式重新打包为 `鲸鱼娘.v2.zpet`：差分帧接入动作组素材池（material pool），各动作组绑定运行时效果预设动作，使导入后在 WebView 模式下呈现「状态激活换帧变体 + 单帧效果运动」的可感知动作表现。

## 背景与当前事实

执行前请先核对以下事实仍成立（以代码为准）：

**现状问题**：`local/packages/鲸鱼娘.zpet`（2026-08-29，10.4MB，2026-09-21 自根目录收纳）导入后每个状态只有一张静态图，manifest 中 17 个动作组 `selectedAppliedActionId` 全为 `null`、`actionGroupMaterialPools` 为 0，因此除应用全局待机呼吸/摇摆外无状态专属动作。

**运行时原生机制**（当前 main，WebView 播放路径，本任务可用的三个原生通道）：

1. 全局待机驱动：`src/runtime/pet-idle-animation-driver.ts`，对任何宠物生效（呼吸 4.8s 周期 ±4px、摇摆 5.6s 周期 ±1.6°、缩放 1.8%），无需素材，非本任务内容。
2. 效果预设动作：`src/runtime/pet-applied-actions.ts` + `pet-motion-contract.ts`，在**单帧图上**施加变换/旋转/裁剪/滤镜运动（translate-y-bob、scale-pulse、micro-tilt 等 8 种预设组合成的模板）。套组经 `suite.actionEditorActionGroupSettings[slot].selectedAppliedActionId` 绑定运行时注册模板 ID（`pet-suite-package-manifest.ts:373` 会保留该字段）。当前 runtime 注册 9 个经过视觉同类项收敛的模板：`soft-breath`、`sleepy-float`、`happy-sway`、`notice-loop`、`expression-pop`、`expression-singing-pop`（显示为“探头显现”）、`expression-angry-pop`、`smug-tilt`、`thinking-tilt`。完整动作定义（包括未进入 runtime 的 authoring 候选）见 `src/runtime/pet-action-template-builtin.ts`；显式绑定无效 ID 时运行时标记为不可用，不自动替换。
3. 动作组素材池：`src/runtime/pet-runtime.ts` 的 `selectRuntimeMaterialForActionGroup`——动作组每次激活时从启用素材中洗牌袋抽取一帧展示（抽完重置、避免连续重复）。套组经 `suite.actionGroupMaterialPools` 携带（`{actionGroupId, coverAssetRef, materialRefs:[{assetRef:{type:'package',assetId},enabled,label}]}`，见 `pet-preferences-types.ts:75` 与 `pet-suite-package-manifest.ts:62`）。**这是差分帧的原生落点**：注意它是「每次激活随机换帧」的变体机制，不是状态内连续逐帧播放；当前 main 运行时没有状态内逐帧播放能力，本任务不引入该代码。

**参照物**：内置小Z 每个状态有 2~3 帧（`src/asset-store/pet-bundled-assets.ts` 中 `*-2.webp`/`*-3.webp` 注册为系统画廊项），效果动作的观感基准以小Z 为准。

**素材与工具入口**：

- 原打包 spec：`local/zpet-unpack/whale-spec.json`（上次打包的完整输入，含 18 assets/17 动作组/画廊映射，v2 在其基础上扩展）。
- 套组源素材：`artifacts/character-suite-generator/whale-chan-full-suite/`（`slots/` 各槽位原图、`suite/` 合成套组、`qa/` 验收记录）。
- 打包器：`local/build-zpet-package.py`（输入 spec JSON 产出 zpet v1；当前**不输出** materialPools 与 action settings，需扩展）。打包限制：单 asset ≤8MB、合计 ≤64MB、assets ≤128、manifest ≤256KB、包 ≤80MB；最终权威校验是应用内 `parsePetSuitePackageArchive`（以导入成功为准）。
- 生图管线：`.agents/skills/openrouter-icu-image`（端点 tokenadvent.com/v1）；差分帧定案手法=**以原帧为底局部编辑+羽化贴回**（静态区 MAE 0.02，禁止全图重生成，否则帧间身份漂移）；抠图定案=isnet v4（RGB 取原图+下肢带补 alpha+限域孔洞填充）。
- 记账纪律：每次生图 API 调用逐笔记 `api-call-ledger.jsonl`，回执必报累计花费与余额。

## 计划分步交付

**步骤 0 — 基线确认**：`npm run dev:pet`（WebView 模式）导入现有 `local/packages/鲸鱼娘.zpet`，记录各状态实际表现（是否有默认模板运动、换图是否正常），作为 v2 对照基线。

**步骤 1 — 打包器扩展**：扩展 `local/build-zpet-package.py`，spec 新增可选字段 `material_pools`（`[[actionGroupId, coverAssetId, [[assetId, enabled, label], ...]], ...]`）与 `action_settings`（`{slot: appliedActionId}`），输出到 manifest 对应位置；沿用现有镜像校验规则。用旧 spec 回归验证不改变既有输出语义。

**步骤 2 — 差分帧生产（分批，每批 QA 通过再开下一批）**：

- 批 1（P0，最高可见度）：`idle`、`working`、`working-research`（后者现为画廊项，可顺带升格）。每状态补 2 帧差分（含原帧共 3 帧）。
- 批 2（P1）：`rest-phone`、`rest-tiptoe`、`rest-popsicle`、`feedback-head-pat`、`feedback-shy`、`feedback-phone-call`、`feedback-thinking`。
- 批 3（P2，额度允许再做）：`expression` 全系（expression、singing、crying、angry、happy、sleepy、smug、confused、star-eyes）与 `trigger-wave`、`trigger-reminder`。
- 每帧 QA：身份一致性（对照套组参考图）、透明通道完整、与原帧静态区对齐（羽化贴回后抽查 MAE）、尺寸与原帧一致。

**步骤 3 — 打包与自验**：基于 `whale-spec.json` 写 v2 spec（assets 增补 `<slot>-f2`/`-f3`、画廊项同步注册、material pools 接线、action settings 绑定推荐模板），产出 `local/packages/鲸鱼娘.v2.zpet`；用应用导入解析作为权威校验。

**步骤 4 — WebView 实机验收**：`npm run dev:pet` 导入 v2 包，对照验收标准逐项确认。

**步骤 5 — 收尾**：回填本任务证据与回执；长期事实（如「zpet 可携带素材池/动作绑定」的实测结论）按需回填 architecture 文档；任务移 verifying/done。

## 效果预设绑定推荐映射

| 动作组 | 推荐模板 ID |
| --- | --- |
| idle | soft-breath |
| working | expression-angry-pop |
| rest-phone | expression-angry-pop |
| rest-tiptoe | expression-pop |
| rest-popsicle | sleepy-float |
| feedback-head-pat | happy-sway |
| feedback-shy | smug-tilt |
| feedback-phone-call | expression-pop |
| feedback-thinking | thinking-tilt |
| expression | expression-pop |
| expression-singing / expression-smug | expression-singing-pop |
| expression-crying / expression-confused | smug-tilt |
| expression-sleepy | sleepy-float |
| expression-angry | expression-angry-pop |

## 验收标准

1. `npm test`、`npm run build`、`npm run docs:check` 通过（打包器改动部分）。
2. `鲸鱼娘.v2.zpet` 通过应用内 `parsePetSuitePackageArchive` 导入解析，无警告。
3. WebView 模式（`npm run dev:pet`）实机：批 1 三个状态反复激活出现不同帧变体；各绑定状态有效果预设运动；摸头等反馈换图正常；与步骤 0 基线对比动作感明显提升。
4. API 记账完整：回执含每批调用次数、累计花费与余额。
5. 包体合规：满足打包器全部尺寸/数量限制。

## 非目标、风险与回滚

- 非目标：DComp 模式与运动转译层；运行时状态内逐帧播放代码；套组既有 18 帧的重绘；其他角色套组。
- 风险：差分帧身份漂移 → 该帧以原帧为底重做，不得全图重生成；包体超 64MB → 差分帧转 WebP 或减少批 3；API 额度紧张 → 批 2/3 可裁剪，批 1 为最低交付。
- 回滚：继续使用旧 `local/packages/鲸鱼娘.zpet`；打包器扩展为纯新增字段，不影响既有 spec。

## 证据与回执

（执行会话填写：批次 QA 记录、记账累计、打包输出 JSON、导入验证结果、步骤 0/4 观察结论。普通截图不入 Git，按仓库 material 规则处理。）

**2026-09-21 阶段回执（步骤 0-1 + 第 2 层绑定）**：

- 步骤 0 基线：`鲸鱼娘.zpet`（v1）导入成功但导入后不自动切换活动套组（应用现有设计，`suite-panel.ts` 仅聚焦切换按钮）；切至鲸鱼娘后静态图正常。
- 打包器扩展完成：`local/build-zpet-package.py` 新增 `action_settings` / `material_pools` spec 字段；镜像 sanitize 规则（settings 必须带数字 `durationMs` 否则整条被丢、模板 ID 必须属于该槽位本地注册集否则静默回退槽位默认）。旧 spec 回归：manifest 与包内容逐字节一致。
- `鲸鱼娘.v2.zpet` 产出（10.4MB）：包内有 17 条模板 settings，应用内 `parsePetSuitePackageArchive` 解析保留这些字段；**这不等于实际绑定完成**。后续真实导入/投影诊断确认，显式 `actionGroups` 的 17 个 `selectedAppliedActionId` 仍为 `null`，V2 优先采用这些值，随后兼容投影还会把 settings 覆写为 `null`。第 2 层绑定尚未验收。
- **素材故障仍未闭环（撤回早先“已修复”的结论）**：两处池克隆保留 `resolvedMaterialSources`、运行时 V2 合并和便携导出剥离均只覆盖局部路径。2026-09-21 后续诊断通过真实 `sanitizePetPreferences → updateActiveSuite → savePetPreferences → loadPetPreferences → createPetRuntimeProjectionFromPreferences` 复现：初始 `feedback-shy` 有解析地址且可用，更新素材池后地址丢失；即使重载传入完整安装注册表，该动作仍从运行时列表消失。`projectPetActionGroupState` 的 `...projection` 会覆盖解析后的池，`sanitizeSuite` 在解析地址后再次调用该函数。此次复现始终保持同一活动套组，不能归因用户未切换。
- **Windows 路径修复的证据边界**：真实 `%5C` 资产 URL 与安全校验存在冲突，Tauri 驱动已先归一化路径分隔符，回归测试覆盖传给 `convertFileSrc` 的参数。但此前直接扫描 LevelDB/WAL 片段并未可靠重建最新值，因此撤回“已证明 appearanceSources 为空、activeSuiteId 回 default、全部 277 个资产均失效”的断言。该局部修复不构成整体导入、切换和加入素材成功的实机证据。
- **另一个独立目录缺陷已复现**：`createSystemGalleryItems` 将当前套组的预览 src 与固定小Z system assetId 组合；`resolveActionEditorPickerItemAssetRef` 按 ID 保存引用，后续解析可得到小Z。正常同 src 的用户图库项会隐藏该条目，但去重仅比较 src 字符串。读取实际 v2 包清单构造与导入器一致的 18 图库项/17 外观映射时，同 URL 下错误条目被隐藏；仅模拟外观 `%5C`→`%2F` 编码变化、图库保留旧 URL 后，出现 17 个非空鲸鱼娘预览携带小Z system ID。`feedback-shy` 可直接解析到 `pet-xiaoz-feedback-shy.webp`。这是实际包清单加模拟 URL 条件的复现，具体实机点击项尚未捕获。
- **稳定性仍待定位**：历史启动日志分别记录 `0xc000001d` 与 `0xc0000005`。现有 WER 仅确认前者故障模块为 `z-pet.exe`，最近访问冲突没有调用栈或可用转储；没有证据确定 GPU/WebView2 为原因。2026-09-21 22:08 的只读检查显示当前桌宠和 Vite 存活，这不等于交互验收通过。

**2026-09-21 用户授权后的修复与自动验证**：

- 目录项按活动套组的真实 `appearanceRefs` 和图库资产 ID 构造，system 条目的图片只来自对应系统注册项，避免把自定义预览图挂在小Z ID 下；控制台展示与点击共用目录构造入口。
- V2 兼容投影保留同组、同 type/assetId 的 user 解析地址；素材池清洗仅保留当前 user refs 对应且通过既有图片安全校验的地址；清空池不恢复旧缓存。已安装注册表优先，缺项可从已清洗的本套组图库和外观引用补足。导入的两次清洗显式传入新注册表，覆盖尚未刷新启动注册表的新资产和只在素材池中的资产。便携导出继续剥离本机解析映射。
- 新增更新→保存→重载→运行时回归、过期注册表服务追加回归、仅素材池资产（非空图库中未收录）的回归、清空池/非法缓存/便携剥离检查。对应状态、导入、服务、运行时测试共 154 项通过；后续补充缓存清洗及导出测试共 17 项通过。
- 打包器将已校验 settings 同步到显式动作组。v2 spec 补 `feedback-thinking → working-research`，使用已有研究姿态图，不生成新图。旧 spec 输出 manifest 与旧包一致，局部 settings/custom groupId/非法模板边界验证通过。
- 最终 `local/packages/鲸鱼娘.v2.zpet`：10,411,563 字节；SHA-256 `d699e6290b89fc88f01d4f8edc3442a56ae022e6fa5d0ddebc5ab4253f1c70be`；18 素材/18 外观映射/17 动作组/17 settings/18 图库项。18 素材及预览字节不变。真实归档解析→内存安装→激活、无注册表保存重载、旧服务注册表追加激活三种场景均确认 **17 个可用运行时组、17 个 user 素材绑定、17 个指定模板**。这是自动化证据，不替代 WebView 实机点击验收。
- 已经被旧版操作写成 system ref 的素材池无法仅凭该引用区分“错误加入”与“有意使用小Z”，不做猜测式迁移；新版包导入为新套组，旧套组保留。
- 控制台针对性回归 4 文件/69 项通过，包含实际 mount→picker/管理素材按钮点击→保存→重载→V2 引用；URL 差异写入测试 Storage 后再挂载。无资产身份的来源保留预览但禁用选择。独立状态审阅发现的损坏旧池输入恢复问题已补 `{}` / `[null]` 回归并通过。
- 最终冻结后 `npm test`：2521 passed、6 failed、9 skipped；所有失败位于未修改的 ops：诊断目录跨平台路径分隔符断言 1 项、symlink EPERM 1 项、tar 将 Windows `C:` 当远端主机 3 项、Pi 重建测试 5 秒超时 1 项。Pi 构建测试独立运行 6/6 通过。日志保存在本机 `local/whale-material-fix-tests-verified.log`。不能称全量测试通过。
- `npm run build`（类型检查及生产构建）、`npm run docs:check`、`npm run check:submodules` 通过。未提交或推送。代码完成后按用户要求重启 WebView；只读截图已确认鲸鱼娘可见，GUI 输入仍受此前 emergency stop 限制，未绕过该限制，实机加入素材操作留待用户复验。原生闪退原因仍未独立定位，不纳入已修复声明。

**2026-10-12 补记（本机素材事实，非本任务执行）**：2026-10-05 晚，维护者确认本机鲸鱼娘 17 个素材池中仅 `feedback-thinking` 为空后，agent 用 `gpt-image-2.5`（ICU 中转）补齐了专属思考素材并装入本机套组（第一版风格偏差撤回，第二版 chroma-key 生成 + isnet-anime 抠图过 QA；canonical 回执 `op-manual-whale-feedback-thinking-2026-10-05-v2`，revision 62→63）。该素材只存在于本机 AppLocalData，未进入任何 `.zpet` 包：NAS `鲸鱼娘.zpet`（2026-10-01 重打包）不含它且思考槽未绑定。后续执行本任务时：重打包 spec 需纳入 `feedback-thinking`（批 2 该槽位视为已有 1 帧），2026-09-21 回执里「思考反馈复用 working-research、不生成新图」不再代表本机现状。事件明细见 [records 2026-10-05](../../records/2026/2026-10/2026-10-05.md)。

## 归档记录（2026-11-01）

按「前提证伪」取消并移入 invalid，未生产任何差分帧。维护者决定：新鲸鱼娘桌宠已重做完成，本任务描述的对象（2026-08-29 的 18 帧旧套组 + legacy `actionGroupMaterialPools` + 打包器补丁）不再是交付目标。

- 本机现状（只读核对）：导入套组「鲸鱼娘」已是 1.5.0 包，导出物 `local/whale-ctx/鲸鱼娘-1.5.0.zpet`（2026-10-31，24 文件 / 2.27MB，WebP），比旧包多出 `working-b` / `working-c` / `working-d` 三帧。
- 数据模型已换代：该包 manifest 走 `suite.actionGroups.version: 2`，多帧写在每组 `visual.materialPool.materials` 内联结构里，不再依赖 legacy `actionGroupMaterialPools`；生成链路是 `local/whale-ctx/export-zpet.mts` 调仓库真实导出 `exportActivePetSuitePackageArchive`，所以本任务步骤 1「扩展打包器输出 material_pools」也不再是前置条件。
- 本机 1.5.0 套组的多帧覆盖度：legacy 17 个素材池中只有 `working` 是 4 帧，其余 16 组各 1 帧；`feedback-thinking` 专属素材仍只存在于本机 AppLocalData。
- 未交付内容：批 1/2/3 差分帧一帧未生成，旧套组 v2 重打包与 WebView 实机验收未执行。
- 仍然有效、不随本任务取消的部分：2026-09-21 的套组素材身份与解析链路修复已随 PR #21 合入 `main`；「素材池洗牌换帧 + 单帧效果预设运动」两条运行时机制的结论已进 architecture 文档，与本任务的补帧计划解耦。
- 重启条件：仅当要回到 18 帧旧套组补差分帧时才重开本任务。给 1.5.0 新套组的其余状态补多帧素材属于新工作，应新建任务并在 `Related` 关联本任务。
