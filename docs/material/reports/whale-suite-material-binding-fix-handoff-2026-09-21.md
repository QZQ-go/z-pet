# 鲸鱼娘套组素材隔离与预设绑定修复：技术说明与提交交接

- 日期：2026-09-21
- 关联任务：ZP-2026-0066（原 ZP-2026-0059，整合时更正撞号），见[任务书](../../tasks/invalid/ZP-2026-0066-whale-chan-diff-frames-zpet.md)
- 交接分支：`feature/whale-chan-diff-frames`（整理时只读核实）
- 用途：集中记录本轮问题原因、全部修改、为什么立即改善、验证结果、6 项 ops 失败及 Git 提交范围。
- 状态：代码修复与自动化验证完成；**用户已于 2026-09-21 完成实机"加入素材"验收，结果通过**。原生闪退原因未定位（与本次修复分离的独立问题）。
- 本文整理没有修改应用代码、重新打包、暂存、提交或推送。任务状态仍以 `docs/tasks/` 中的位置为准，本文不是任务完成声明。

## 1. 用户目标与本轮范围

用户最初要求核对小Z动作逻辑及鲸鱼娘导入后缺少动作的原因，随后明确收窄到第 2 层：至少为现有素材绑定效果预设模板。用户又反复报告：鲸鱼娘能够显示，但在交互蓝图的“管理素材”中加入图片后，素材及动作表现变成小Z。

用户明确要求素材和动作模板解耦，以套组作为素材边界；每次修改完成后重启 WebView 桌宠。本轮修复遵循该范围：

- 修复目录预览与保存身份不一致。
- 修复用户素材在编辑、导入、保存、重载及 V2 投影中失去解析地址。
- 修复包内预设设置未真正进入动作组的问题，重建鲸鱼娘 v2 包。
- 使用已有 18 张素材，不调用生图或视频 API，不生产差分帧，不引入连续逐帧播放。
- 不切换 DComp，不修改 Tauri 权限，不放宽图片来源安全白名单。

`.zpet` 容器仍是 `zpet version 1`；文件名中的 v2 是这套素材包的迭代版本。应用内部的 `actionGroupsV2` 是另一层数据模型，不应混为一谈。

## 2. 先区分三种数据和三类故障

| 数据 | 职责 | 本轮故障 |
| --- | --- | --- |
| `assetRef` | 确定使用哪一张素材，包含 type 和 assetId | 预览是鲸鱼娘，保存的身份却可能是小Z system 引用 |
| `src` / `resolvedMaterialSources` | 将素材身份解析为当前设备能读取的图片地址 | 引用仍正确，但地址被清洗或投影丢弃，动作组不可用 |
| `selectedAppliedActionId` | 决定对选定图片施加什么效果模板 | settings 有绑定，显式动作组却是 null，V2 优先采用 null |

因此“变成小Z”“动作消失”“指定模板不生效”不是一个笼统故障。三条路径互相叠加，仅修其中一处不足以闭环。

## 3. 修改一：预览图片与保存的素材身份保持一致

### 3.1 原因

旧 `createSystemGalleryItems` 将当前槽位的图片和固定默认 system ID 组合。套组替换外观后，可能生成这样的条目：

```text
预览 src：鲸鱼娘害羞图片
assetId：system:default-pet/feedback-shy
```

点击处理依据 assetId 生成引用，而非依据预览图片猜测身份。因此加入后保存为小Z的 system ref，后续注册表解析得到 `pet-xiaoz-feedback-shy.webp`。

旧目录会按图片 URL 字符串去重。当用户图库项与该错误条目的 URL 完全相同时，错误条目被隐藏；同文件的新旧编码不同则可能漏出。因此 URL 去重只能掩盖错误，不能保证素材身份正确。

调查通过真实函数复现了错配。使用实际鲸鱼娘包清单构造 18 图库项和 17 外观映射时，同 URL 下错误候选被隐藏；模拟外观 `%5C` 改为 `%2F`、图库保留旧 URL 后，出现 17 个“鲸鱼娘预览＋小Z ID”候选。**这是条件性复现，不是捕获了用户当次点击的现场数据。**

### 3.2 修改

- `src/console/panels.ts`：system 项按真实 system ref 查注册表，图片也取同一注册项；无显式引用时，只能由已知内置来源识别 system 身份。
- `src/console/action-editor-gallery-catalog-adapter.ts`：基于当前套组图库、`appearanceRefs` 和真实 user ID 构造目录；没有图库成员的 user 外观引用也能生成正确的用户条目。
- `src/console/app-rendering.ts`：素材展示与点击侧共用目录构造，避免两条路径分别推导身份。
- `src/console/action-editor-picker.ts`：没有资产身份的旧式自定义来源可以预览，但禁用选择，不再伪装为 system 项或产生无效加入。

**直接效果：下一次刷新目录并加入素材时，保存的就是该套组的真实引用。** 无需依赖 URL 恰好一致。

## 4. 修改二：从单图外观进入素材池时保留原图和新图地址

导入套组可以只有槽位外观引用，没有旧式组级单图引用。旧初始化逻辑找不到组级引用时建立空池，第一次加入素材就可能没有保留原来的槽位图片。

- `src/console/action-editor-panel.ts`：从当前偏好的槽位 `appearanceRefs` 和 `appearanceSources` 提取初始素材；首次创建池时传入。加入新素材时，把所选条目的已知 src 一并带入解析映射。
- `src/console/action-editor-material-pool-actions.ts`：支持以槽位真实引用和地址建立初始素材及封面；提供合并解析来源的 helper；克隆素材池时复制解析映射。

效果是原始槽位素材能够进入显式素材池，新素材也有即时可用的地址。素材池仍采用动作激活时选取素材的既有规则，不会因此变成状态内连续播放多帧。

## 5. 修改三：修复 V2 投影和偏好克隆造成的地址丢失

### 5.1 为什么引用正确也会没有动作

V2 动作组以稳定引用为核心。`projectPetActionEditorInputsFromActionGroupsV2` 重建的平铺素材池只包含 refs，不携带本机解析地址。旧 `projectPetActionGroupState` 用 `...projection` 覆盖已解析好的素材池，因此可能出现“先解析，随后又丢失”。

运行时 `isRuntimeActiveActionGroup` 对非兜底、非 idle 的显式素材池要求至少一个启用素材带 src。缺少地址时，整个动作组会被排除，不只是缩略图加载失败。

修复前通过实际函数链 `sanitize → updateActiveSuite → save → load → runtime projection` 复现：害羞动作初始可用，更新素材池后消失，即使重载提供完整注册表仍消失；活动套组始终相同，不能归因用户没有切换。

### 5.2 修改

- `src/suite/pet-action-group-updates.ts`：V2 决定素材池成员；本机地址只从同组、同 type/assetId、仍存在的新成员中带回。清空池不会恢复旧素材。
- `src/state/pet-preferences-suite-library.ts` 和 `src/state/pet-preferences-service-state.ts`：克隆时保留并复制用户素材解析映射。
- `src/pet-app/runtime-projection.ts`：V2 生成平铺池后，从当前偏好对应素材池合并解析信息，再构造运行时动作。
- `src/state/pet-preferences-suite-library.ts`：有有效 V2 时，先清洗旧式素材池再投影，避免旧字段为 `{}` 或 `[null]` 时抛异常。此问题由独立审阅发现，已补回归。

前期补丁只覆盖克隆及运行时末端合并；地址若已在上游被覆盖，末端无从恢复。本轮补齐上游断点，才形成完整链路。

## 6. 修改四：新导入、旧注册表及无注册表重载都能解析

应用启动时加载的安装注册表不一定包含后来导入的资产。旧流程虽然安装成功并取得地址，但中间再次清洗偏好时没有始终携带新注册表。

修改点：

- `src/state/pet-preferences-suite-package.ts`：追加导入套组后的清洗显式传入导入选项里的安装注册表。
- `src/suite/pet-suite-package-import.ts`：最终附加图库后的清洗也使用本次安装生成的注册表。
- `src/state/pet-preferences-suite-library.ts`：利用已清洗的本套组图库和外观 ref/src 建立局部补充注册项；正式安装注册表优先。
- `src/state/pet-preferences-sanitizers.ts`：仅保留当前素材池中 user refs 对应、且通过既有 `isSafePetImageSource` 校验的地址，不盲信整个缓存。
- `src/suite/pet-suite-asset-resolver.ts`：保留已知映射，注册表成功解析的地址覆盖旧值。

这同时覆盖“素材只在动作池中，未出现在非空图库里”的情况。不能只从图库重建就宣称覆盖全部合法包，所以导入侧新注册表传递和安全缓存保留都需要存在。

便携边界仍由 `createPortableSuite` 剥离 `resolvedMaterialSources`。这份本机映射不会作为便携素材池字段传播，接收端重新安装解析。安全校验保留原规则；地址格式可接受不等于文件一定存在或内容一定匹配。

## 7. 修改五：Windows 文件路径规范化

`src/asset-store/pet-tauri-app-data-asset-store.ts` 在调用 `convertFileSrc` 前，把 Windows 反斜杠转为正斜杠。

原因是 Rust 返回的反斜杠路径会被编码为 `%5C`，而既有安装资产路径安全规则会拒绝含反斜杠的路径段。修复规范化了输入，不放宽安全规则；测试验证实际传给转换函数的路径。

这是前期已落地、本轮一并交接的局部修复。它只解决路径表示与校验的冲突，不能单独解决错误 system 身份、V2 地址覆盖和模板 null 优先级。

此前基于 LevelDB/WAL 片段断言“最新 activeSuiteId 回到默认、appearanceSources 为空、全部 277 个资产失效”的证据不充分，已经撤回。不能将这些历史推测写成提交说明中的既定事实。

## 8. 修改六：17 条预设真正进入动作组，并补齐思考素材

### 8.1 原因

前期打包器在 settings 写入 17 条预设，但显式 `actionGroups` 中的 `selectedAppliedActionId` 全是 null。

V2 转换优先采用显式组，只有没有显式组时才由 settings 生成默认组；兼容投影又会把 V2 选择值回写 settings。因此解析时仍有 17 条 settings，不代表导入后绑定生效。

修复前真实链路结果：manifest/parse/portable settings 有 17 条绑定，V2 17 个选择值全为 null，最终导入和激活后的 settings 也被覆盖为空。null 仍可能使用默认效果，不能等同于完全没有动画。

### 8.2 修改与产物

- `local/build-zpet-package.py`：先校验 settings，再按 `visualSlot` 同步到显式组；没有 settings 的旧 spec 仍保持 null 语义。此前新增的 material_pools/settings 打包能力也包含在本机打包器中。
- `local/zpet-unpack/whale-spec-v2.json`：保留 17 条预设，并补 `feedback-thinking → working-research`，使用现有研究姿态素材。
- 重建 `local/packages/鲸鱼娘.v2.zpet`。

| 项目 | 最终结果 |
| --- | --- |
| 文件大小 | 10,411,563 字节 |
| 图片素材 | 18 张，素材及预览字节与此前一致 |
| 外观映射 | 18 条 |
| 动作组 / settings | 17 / 17 |
| 图库项 | 18 |
| SHA-256 | `d699e6290b89fc88f01d4f8edc3442a56ae022e6fa5d0ddebc5ab4253f1c70be` |

旧 spec 生成的 manifest 与旧包一致；局部 settings、自定义 groupId 与 visualSlot 不同、非法模板拒绝等边界已验证。

**重要：上述三个 `local/` 文件均被 Git 忽略。普通提交不会包含打包器修复、spec 或二进制包。** 不应在 PR 中声称它们已入库。若后续需要版本化，交由 Git 会话另行明确收纳策略，不应直接把整个 local 目录强制加入。

## 9. 为什么修改后会立即改善

这套系统原本就有图片、动作模板和执行能力，问题发生在必经的数据传递环节。

1. 下一次选择素材时，正确 assetRef 立即写入，避免解析成小Z。
2. 下一次状态更新时，src 保留下来，动作组不再因不可用被过滤。
3. 新导入时即携带安装结果，不需要等重启刷新注册表。
4. 新包导入时，V2 直接获得指定模板，下一次动作激活即可执行现有效果。

因此改善来自正确数据进入已有执行路径，不是新生成了动画，也不是缓存等待后偶然恢复。全局待机驱动和单图效果模板原本就能作用于不同角色素材。

这不代表所有旧数据自动修复：已被旧操作写成 system ref 的素材，无法区分误加入还是用户有意使用小Z，所以没有猜测式迁移。用户应导入新包为新套组并切换，或在旧组中明确重新选择正确素材；原套组不会被自动删除。

## 10. 验证结果、证据和局限

### 10.1 已完成验证

- 控制台针对性测试：4 文件、69 项通过。覆盖真实挂载控制台、picker 或管理素材按钮点击、保存、重载、V2 引用；URL 编码差异写入测试 Storage 后再挂载；覆盖默认套组、无图库 user 外观及无身份来源禁选。
- 真实鲸鱼娘包：归档解析、内存安装、激活，以及无注册表保存重载、旧注册表服务追加激活三场景，均确认 17 个可用运行时组、17 个 user 素材绑定、17 个指定模板。
- 状态及导入：覆盖仅素材池资产、清空池、非法或过期缓存、便携剥离，以及有效 V2 搭配损坏旧池 `{}` / `[null]` 的恢复。
- `npm run build`：通过，包含 Pi 资源构建、TypeScript 类型检查、Vite 生产构建。
- `npm run docs:check`：通过。
- `npm run check:submodules`：通过。
- `git diff --check`：无补丁格式错误，仅已有文件的 CRLF/LF 提示。
- 独立状态审阅：发现的旧池恢复回归已修复并独立复现通过，指定范围无剩余明确阻断。

### 10.2 最终全量结果

代码冻结后的 `npm test`：**2521 passed、6 failed、9 skipped**；238 个测试文件中 234 通过、3 失败、1 跳过。6 项失败全部位于本轮未修改的 ops 文件，详见下一节。不能宣称全量测试通过，也没有关闭失败测试来伪造通过。

本机日志：

- `local/whale-material-fix-tests-verified.log`：冻结后的最终全量结果。
- `local/whale-material-fix-build-verified.log`：最终成功构建。

这些日志不提交 Git，属于本机可清理证据；本文保留脱敏结论，不依赖日志永久存在。更早测试在代理仍修改代码/测试时运行，曾包含控制台失败或临时类型错误；不得用中间结果替代最终冻结结果。

### 10.3 实机与闪退边界

最终 WebView 实例已重新启动，观察到鲸鱼娘可见，进程响应且 1420 端口监听。此前 GUI 输入被 emergency stop 锁定，没有重启输入服务或绕过限制；jsdom 点击测试不能冒充 WebView 实机点击验收。**补记（2026-09-21，git 会话）：用户随后完成真实桌面"加入素材"操作复验，结果通过；本节自动化边界不再构成未验收项。**

历史日志确认发生过 `0xc000001d` 和 `0xc0000005`。前者有 WER 指向 z-pet.exe，最近访问冲突没有对应调用栈或可用转储。没有证据归因 GPU，也没有证据证明本轮修复了原生闪退。提交说明应将素材修复与闪退未知问题分开。

## 11. 最终失败的 6 项 ops 测试

### 11.1 诊断目录跨平台路径一致性

- 文件：`ops/read-chat-diagnostics.test.mjs:39`
- 测试：`discovers the same platform app data directories as chat storage`
- 意图：诊断工具与聊天存储使用一致的平台应用数据目录。
- 实际：Windows 上模拟查询 darwin 路径，预期 `/home/test/Library/Application Support/com.qzq.zpet/diagnostics/chat`，得到 `\home\test\Library\Application Support\com.qzq.zpet\diagnostics\chat`。
- 判断：明确的跨平台路径分隔符行为不一致；不能仅凭此推断本机 Windows 的真实目录定位也错误。

### 11.2 诊断读取器不跟随符号链接

- 文件：`ops/read-chat-diagnostics.test.mjs:147`
- 测试：`does not follow symbolic links or read directories named as journal files`
- 意图：验证读取器不跟随符号链接、不把同名目录当日志文件读取。
- 实际：准备测试数据时 `fs.symlink` 报 `EPERM: operation not permitted, symlink ...`。
- 判断：失败发生在创建符号链接阶段，未验证到后续保护逻辑。不能称为读取器已跟随链接，也不能称防护验证通过。

### 11.3 Pi 资源构建可重复性和许可证完整性

- 文件：`ops/pi/build-runtime.test.mjs:81`
- 测试：`rebuilds identical resources from locked inputs and ships every recorded license`
- 意图：再次从锁定输入构建资源，比较结果并检查许可证。
- 实际：最终全量执行报 `Test timed out in 5000ms.`。
- 判断：没有返回产物不一致或许可证缺失断言；是超过时限。此前该文件独立执行 6/6 通过，但全量超时仍保留为失败，具体原因未进一步确认。

### 11.4 官方 Node 归档校验、提取和离线缓存复用

- 文件：`ops/pi/prepare-node-runtime.test.mjs`
- 测试：`verifies official archives, extracts only node and LICENSE, and reuses the cache offline`
- 意图：验证官方归档、仅提取 Node 与 LICENSE，并离线复用缓存。
- 实际：测试准备阶段创建模拟归档，`tar -czf C:\...\node-v24.21.0-darwin-arm64.tar.gz ...` 失败，输出 `tar (child): Cannot connect to C: resolve failed`，退出 128。
- 判断：调用到的 tar 将 `C:` 按远端主机语法处理。模拟归档未创建成功，没有执行到完整功能验证。

### 11.5 缓存缺失或损坏与未验证下载拒绝

- 文件：`ops/pi/prepare-node-runtime.test.mjs`
- 测试：`fails offline for a missing or corrupt cache and rejects an unverified download atomically`
- 意图：验证离线缺缓存/坏缓存会失败，未通过验证的下载不会部分写入有效状态。
- 实际：同样在模拟归档创建时因 tar 处理 Windows `C:` 路径失败。
- 判断：未验证到缓存及下载拒绝行为，不能据此认定保护逻辑已失效。

### 11.6 下载前拒绝未锁定目标

- 文件：`ops/pi/prepare-node-runtime.test.mjs`
- 测试：`rejects an unpinned target before downloading`
- 意图：在下载前拒绝没有被锁定的目标。
- 实际：同样在准备模拟归档时失败，输出 `Cannot connect to C: resolve failed`。
- 判断：未执行到目标拒绝验证。

六个失败用例对应四类问题：路径分隔符、symlink 权限、构建超时、影响三个用例的 tar 盘符解释。它们不属于本次素材代码改动，但不能因此自动忽略；本轮没有修复这些 ops 项。

## 12. Git 会话提交范围

以下是整理文档时对当前工作区的只读核对。提交会话仍需检查届时差异，不能不加区分地暂存全部工作区。

### 12.1 本次运行时代码

```text
src/asset-store/pet-tauri-app-data-asset-store.ts
src/console/action-editor-gallery-catalog-adapter.ts
src/console/action-editor-material-pool-actions.ts
src/console/action-editor-panel.ts
src/console/action-editor-picker.ts
src/console/app-rendering.ts
src/console/panels.ts
src/pet-app/runtime-projection.ts
src/state/pet-preferences-sanitizers.ts
src/state/pet-preferences-service-state.ts
src/state/pet-preferences-suite-library.ts
src/state/pet-preferences-suite-package.ts
src/suite/pet-action-group-updates.ts
src/suite/pet-suite-asset-resolver.ts
src/suite/pet-suite-package-import.ts
```

### 12.2 本次测试

```text
src/asset-store/pet-tauri-app-data-asset-store.test.ts
src/console/action-editor-create-group-panel.test.ts
src/console/action-editor-material-pool-actions.test.ts
src/console/action-editor-panel.test.ts
src/console/gallery-panel.test.ts
src/pet-app/runtime-projection.test.ts
src/state/pet-preferences.test.ts
src/suite/pet-action-group-updates.test.ts
src/suite/pet-suite-package-import.test.ts
```

其中 `src/console/action-editor-material-pool-actions.test.ts` 在交接时是未跟踪新增文件，不能漏交。其余测试包含新增回归及对旧“自定义图片可以冒用 system 身份”等错误假设的修正。

真实本机包专项验收使用过临时探针，已清理。仓库保留可重复的通用测试，不让常规测试依赖被忽略的本机鲸鱼娘包。

### 12.3 文档

```text
docs/tasks/invalid/ZP-2026-0066-whale-chan-diff-frames-zpet.md
docs/material/reports/whale-suite-material-binding-fix-handoff-2026-09-21.md
```

任务书记录授权范围、修复及验收边界；本文集中承接提交交接与详细解释。原任务中的差分帧生产未完成，不应因本次修复而移动为 done。

### 12.4 本机产物与不应混入的文件

本机交付物（已核实被忽略）：

```text
local/build-zpet-package.py
local/zpet-unpack/whale-spec-v2.json
local/packages/鲸鱼娘.v2.zpet
```

整理时工作区还有 `.agents/agents/`、`.agents/skills/openrouter-icu-image/`、`.zcode/`、`artifacts/`，以及 `development/` 下未提交的本机草稿 `reference-shotlist-v2.md` 等未跟踪内容，不属于本文列出的代码修复提交范围。不要使用无差别暂存把它们带入；不要提交普通截图、临时日志、用户本机数据或生成目录。

本会话未执行任何 Git 暂存、提交、推送或分支切换。Git 操作留给用户的专门会话。

## 13. 可复用的提交说明草案

建议标题：

```text
fix(suites): preserve imported material identity and resolution through editing
```

说明正文可采用：

> 修复导入套组在动作素材目录中预览为用户图片、加入后却保存为默认小Z system 引用的问题，统一目录渲染和点击使用的资产身份。补齐 V2 投影、导入、偏好清洗及保存重载中的用户素材地址传递，使新安装资产和仅存在于素材池的资产不再因缺少 src 被运行时排除。保留图片安全校验、便携导出剥离及默认套组行为，新增真实按钮点击与持久化链路回归。
>
> 构建、文档及子模块检查通过；全量测试 2521 通过、6 个 ops 失败、9 跳过，失败明细见本交接报告。WebView 已重启并观察到角色显示，用户实机加入素材验收已通过（2026-09-21 补记）；不声明原生闪退已修复。鲸鱼娘打包器/spec/新包位于被忽略的 local 目录，作为本机交付物另行交接，不声称随普通 Git 提交入库；**后续如为本分支建 PR，需在 PR 描述中显式注明打包器与 v2 spec 不入库的边界**。

提交前仍按仓库门禁执行检查，并如实保留失败结果。不要把“代码已修复”“自动化已通过”“实机已验收”和“本机包已入库”合并成一个未经证实的完成声明。
