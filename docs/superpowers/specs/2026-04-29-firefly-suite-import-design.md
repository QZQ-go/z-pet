# Q版流萤本机自定义套组导入设计

> 日期：2026-04-29  
> 状态：draft-approved-for-planning  
> 范围：把本机已准备好的 `Q版流萤` 素材目录接入为可编辑的本机自定义桌宠套组

## 背景

素材目录已经准备在：

```text
/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出
```

目录中当前包含 33 张 `.webp` 图片，文件名覆盖休息态、工作态、表情与触发态等语义。用户选择的接入目标是“本机自定义套组”，不是随应用发布的官方内置套组，也不是优先生成 `.zpet` 分享包。

因此，本次设计应复用现有 `Q版甘雨` 导入模式：外部素材目录不进入 `src/assets/`，而是安装到 app data asset store，并在 preferences 的 suite library 中追加一只可编辑套组。

## 目标

1. 从 `Q版流萤-素材导出` 目录读取所有 `.webp` 素材。
2. 安装素材到本机 app data asset store，使用稳定的 `user:upload/firefly-*` asset id。
3. 创建或刷新一只 `Q版流萤` 套组，suite id 为 `user-firefly-suite`。
4. 将主要运行时槽位绑定到明确的流萤素材。
5. 将未绑定素材作为该套组图库项保留，供动作编辑后续替换使用。
6. 支持 dry-run 预检，并支持可选 `--activate` 导入后切换到流萤套组。

## 非目标

1. 不把流萤素材复制到 `src/assets/`。
2. 不把流萤注册为 system suite 或 built-in asset。
3. 不在本次实现中新增新的 `PetVisualSlot`。
4. 不在本次实现中改变 `.zpet` portable package schema。
5. 不改动作调度、motion preset、runtime renderer 或 Tauri 窗口行为。

## 推荐方案

采用“专用导入器”方案：新增与 `src/pet-ganyu-suite-import.ts` / `ops/import-ganyu-suite.mjs` 对称的流萤导入实现。

这个方案比抽象通用导入框架更适合当前需求，因为：

- 当前只有甘雨和流萤两个明确的离线导入脚本，过早抽象会扩大改动范围。
- 流萤文件名与甘雨不完全一致，需要人工确认槽位绑定，专用导入器更直接。
- 与现有测试模式一致，可以快速覆盖导入计划、data URL 解码、suite 写入和 active suite 行为。

## 素材槽位绑定

本次仅绑定当前已支持的 9 个 `PetVisualSlot`：

| Slot | 文件名 | Asset ID |
| --- | --- | --- |
| `idle` | `Q版流萤（表情-星星眼）.webp` | `user:upload/firefly-idle` |
| `working` | `Q版流萤（工作态）.webp` | `user:upload/firefly-working` |
| `rest-phone` | `Q版流萤（休息态-玩手机）.webp` | `user:upload/firefly-rest-phone` |
| `rest-popsicle` | `Q版流萤（休息态-吃冰棍）.webp` | `user:upload/firefly-rest-popsicle` |
| `rest-looking` | `Q版流萤（休息态-张望-2）.webp` | `user:upload/firefly-rest-looking` |
| `rest-tiptoe` | `Q版流萤（休息态-踮脚观察【Hephaestu】-2）.webp` | `user:upload/firefly-rest-tiptoe` |
| `feedback-shy` | `Q版流萤（触发态-害羞-2）.webp` | `user:upload/firefly-feedback-shy` |
| `feedback-phone-call` | `Q版流萤（触发态-打电话-3）.webp` | `user:upload/firefly-feedback-phone-call` |
| `feedback-head-pat` | `Q版流萤（触发态-摸头）.webp` | `user:upload/firefly-feedback-head-pat` |

`Q版流萤` 目录没有裸名 `Q版流萤.webp`，因此 `idle` 选择当前最适合作为默认静态表现的 `表情-星星眼`。如果后续补充更标准的默认待机素材，只需要更新导入器中的 `SLOT_FILE_NAMES.idle` 和对应测试期望。

## 数据流

### 预检

1. 读取外部素材目录。
2. 过滤 `.webp` 文件。
3. 生成导入计划：
   - `galleryItems`：全部可导入图片。
   - `boundSlots`：已命中主槽位的文件。
   - `unboundItems`：未绑定到 runtime slot 的图片。
4. dry-run 输出图片总数、绑定槽位数和绑定明细。

### 安装

1. 对每个 gallery item 解码或读取 `.webp` bytes。
2. 调用 app data asset store 写入 `uploads/<asset-name>.webp`。
3. 更新 installed asset index。
4. 每个资产返回稳定 `assetId` 与 runtime-facing `src`。

### 写入套组

1. 读取现有 preferences。
2. 如果已存在 `user-firefly-suite`，刷新该套组；否则追加新套组。
3. `appearanceRefs` 写入 `{ type: "user", assetId }`。
4. `appearanceSources` 写入 app data resolver 返回的可加载 URL，用于当前兼容路径。
5. `galleryItems` 挂到 `suiteId: "user-firefly-suite"`。
6. 默认不改变 `activeSuiteId`；传入 `--activate` 时切换到流萤。
7. 经 `sanitizePetPreferences()` 回写，保证 runtime 投影和 suite library 一致。

## 文件改动

计划新增：

- `src/pet-firefly-suite-import.ts`：纯 TypeScript 导入计划、data URL 解码、suite 应用和 Tauri driver 编排。
- `src/pet-firefly-suite-import.test.ts`：覆盖文件分类、槽位绑定、suite 写入与解码。
- `ops/import-firefly-suite.mjs`：本机一次性导入脚本，直接读取素材目录和 WebKit localStorage 数据库，便于真实桌面应用数据接入。

计划更新：

- `package.json`：新增 `ops:import-firefly-suite` 脚本。

## 错误处理

- 源目录不存在时，ops 脚本直接失败并说明目录。
- 必需绑定素材缺失时，dry-run 可显示缺失；正式导入应失败，避免创建半成品核心套组。
- 素材安装失败时不写 preferences。
- 重复导入应刷新同一 `user-firefly-suite` 与同一组 `user:upload/firefly-*` 资产，而不是创建重复套组。
- 默认不自动切换 active suite，避免破坏用户当前桌宠；需要切换时使用 `--activate`。

## 测试策略

1. 单元测试导入计划：确认 33 张图片全部识别，9 个主槽位绑定正确，未绑定项数量正确。
2. 单元测试 data URL 解码：只接受 `image/webp`。
3. 单元测试 suite 写入：导入后新增 `Q版流萤`，默认不替换 active suite。
4. 单元测试 suite refs：核心槽位写入 `type: "user"` 与 `user:upload/firefly-*`。
5. 运行相关测试：`npx vitest run src/pet-firefly-suite-import.test.ts`。
6. 最终运行 `npm test` 与 `npm run build`。

## 验收标准

- dry-run 能报告 33 张图片与 9 个绑定槽位。
- 正式导入后 app data asset store 中存在流萤图片条目。
- preferences 中存在 `user-firefly-suite` / `Q版流萤`。
- `Q版流萤` 套组有 33 个 suite-scoped gallery items。
- 9 个 runtime 槽位均可通过 `appearanceRefs` 解析到用户资产。
- `--activate` 能将 active suite 切换到 `user-firefly-suite`；不传时保持当前 active suite。
- 测试和构建通过。

## 自检

- 无 `TBD` / `TODO` 占位。
- 不要求用户重新 build 应用来使用自定义套组。
- 不把本机绝对路径写入 suite fact；suite 使用 `user:upload/firefly-*` 逻辑 asset ref。
- 不改变 runtime、motion、slot contract 或 portable package schema。
- 范围聚焦于本机自定义套组导入，没有混入官方内置套组或分享市场能力。
