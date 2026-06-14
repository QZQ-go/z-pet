# Suite Library Asset Card Roadmap

> 状态：active
> 维护人：qzq
> 创建日期：2026-06-12
> 触发背景：当前桌宠套组页只能看到套组名称和少量计数，用户难以直观看出每个套组的角色、素材内容、体积和完整度。

## 目标

把控制台里的 `桌宠套组` 页面从“设置项卡片”升级为“可浏览、可比较、可管理的桌宠资源库”。

新的套组列表应以横向资产卡片为主：每张卡片展示缩略图或动态预览、套组名称、当前使用状态、图片数量、动作组数量、图库项数量、估算体积、来源和完整度，让用户可以一眼判断“这只桌宠是什么、内容多不多、是否值得切换或导出”。

## 非目标

- 不改变桌宠套组的持久化主结构。
- 不改变导入、导出、切换、删除、恢复默认的业务语义。
- 不把 `tools/z-pet-tool` 接入运行时或控制台页面。
- 不在本路线内实现完整动作编辑器或图库重构。
- 不把控制台套组页做成营销式 hero、素材商城或瀑布流展示页。

## UI Shape Brief

```text
Surface lane: desktop settings workspace
Current object: 本机桌宠套组库与当前 active suite
Primary user task: 浏览、比较、切换、导入、导出桌宠套组
Main layout: 顶部紧凑 active suite summary toolbar + 下方横向 suite asset row list
Information hierarchy: 预览 > 名称/状态 > 素材与动作统计 > 来源/大小/完整度 > 低频操作
State expression: 当前使用 tag、最近导入 focus、缺失素材 warning、导入/导出 busy
Action area: 顶部导入/导出 action row；每行保留切换和更多菜单
Density budget: 行高 112-140px，一屏至少可见 4 个套组
Card / surface budget: 仅重复 suite row 使用 card，不再用小竖卡或卡片套卡片
Typography budget: 页面标题 24px 内，套组名 17-20px，metadata 12-13px
Anti-pattern to avoid: 大面积空白、decorative gradient、每个字段做 tag pile、主按钮分散
Standalone QA URL: http://localhost:1420/?view=console&section=suite
```

## 参考模式

本路线不复制外部项目外观，只借鉴成熟资源管理界面的信息组织：

- Steam Library：用封面 / 横幅让每个资源对象有强识别度。
- Finder / Files list：横向行列表适合比较名称、大小、日期、类型等 metadata。
- Adobe Creative Cloud Libraries：素材库以缩略图和资源类型作为第一识别层。
- App Store / package manager：状态、来源、版本和主操作要集中且可扫读。

落到 `z-pet` 中，桌宠套组更像“一只可安装、可切换、可分享的本地角色资产”，而不是普通设置分组。

## 当前事实

当前套组页主要落点：

- `src/console/panels.ts`
  - `renderPetSuitePanel`
  - `formatSuiteCardMeta`
  - `renderSuiteDeleteConfirmation`
- `src/console/suite-panel.ts`
  - 导入 / 导出 / 切换 / 删除 / Hatch review 交互绑定
- `src/console/suite-panel.test.ts`
  - 套组菜单、导入、切换、删除等 DOM 行为测试
- `src/styles/console.css`
  - `.pet-console-suite-hero`
  - `.pet-console-suite-grid`
  - `.pet-console-suite-card`
- `src/state/pet-preferences-types.ts`
  - `PetSuite`
  - `PetSuiteLibrary`
  - `PetGalleryItem`
  - `SuiteAppearanceRefs`
- `src/asset-store/pet-installed-asset-store.ts`
  - installed user asset index 已有 `mime`、`size`、`imageSize`、`source`、`packageId`

当前页面的问题：

- suite card 是小竖卡，信息密度低。
- active suite hero 占用过大，但没有提供更多可比较信息。
- 预览缺失，用户只能靠名字判断内容。
- 元信息只覆盖图片覆写和新增动作组数量，无法表达包体大小、图库项、来源和完整度。
- 多套组场景下，一屏可见对象太少，资源库感不足。

## 信息模型

新增一个纯 UI 投影，建议命名为 `PetSuiteCardSummary`。它不是持久化模型，只从现有 preferences、asset registry 和 installed asset index 推导。

建议字段：

```ts
interface PetSuiteCardSummary {
  suiteId: string;
  name: string;
  isActive: boolean;
  provenanceLabel: string;
  previewSources: string[];
  primaryPreviewSrc: string | null;
  imageCount: number;
  galleryItemCount: number;
  configuredSlotCount: number;
  actionGroupCount: number;
  createdActionGroupCount: number;
  totalAssetBytes: number | null;
  formatLabels: string[];
  maxImageSizeLabel: string | null;
  completeness: {
    configured: number;
    expected: number;
    ratio: number;
    label: string;
    tone: "neutral" | "warning" | "success";
  };
}
```

字段来源：

- `previewSources`：优先从 `appearanceRefs` 解析到的素材，其次 `appearanceSources`，再 fallback 到 `galleryItems` 中的图片。
- `imageCount`：去重后的 `appearanceRefs` / `appearanceSources` / `galleryItems` 图片数量。
- `galleryItemCount`：`suite.galleryItems.length`。
- `configuredSlotCount`：`appearanceRefs` 与 `appearanceSources` 覆盖的 slot 去重数。
- `createdActionGroupCount`：`suite.createdActionGroups.length`。
- `actionGroupCount`：默认动作组覆盖数 + `suite.actionGroups` + `createdActionGroups`，第一波可先展示“新增动作组”以避免误导。
- `totalAssetBytes`：优先统计 installed asset index 中被当前 suite 引用的 user asset size；无法解析时显示 `-` 或 `未知大小`。
- `formatLabels`：从 installed asset index 的 `mime` 聚合为 `PNG` / `WebP`；没有 index 信息时不显示。
- `maxImageSizeLabel`：从 installed asset index 的 `imageSize` 取最大边，例如 `512px`。
- `completeness`：MVP 先按核心外观槽位覆盖率计算，后续可接动作组完整度。

核心外观槽位建议第一波使用：

```text
idle, working, rest-phone, rest-tiptoe, rest-popsicle, rest-looking
```

后续 Hatch / 开放包格式稳定后，可把表达、反馈和自定义动作组纳入更细的完整度计算。

## 视觉结构

### 页面框架

保留顶部页面标题，但把 active suite 区域收窄成 summary toolbar：

```text
Suite Library
桌宠套组
当前使用：猫娘小Z · 1 个本机套组 · 0 张图片 · 未估算大小

[添加默认套组] [导入文件] [导入目录] [安装 Hatch 结果] [导出套组]
```

要求：

- active summary 不再使用大面积 hero。
- 顶部 action row 继续承接导入 / 导出主路径。
- 导入 / Hatch review 仍插入到 summary 下方、列表上方。

### 横向套组卡片

推荐卡片结构：

```text
┌─────────────────────────────────────────────────────────────────────┐
│ [96x96 preview]  猫娘小Z                              [当前使用] [⋯] │
│                 0 张图片 · 0 个图库项 · 0 个新增动作组 · 未估算大小   │
│                 默认套组 · WebP · 最大 512px                         │
│                 [idle] [working] [rest]              完整度 0 / 6     │
└─────────────────────────────────────────────────────────────────────┘
```

布局规则：

- 卡片改为 `display: grid`，建议列：`104px minmax(0, 1fr) auto`。
- 预览区固定 `88-104px`，不可被文字撑大。
- 中部信息区使用 2-3 行，最多一行 chips。
- 右侧 action 区固定宽度，放当前状态 / 切换按钮 / 更多菜单。
- 窄窗口下卡片可折为 `preview + content`，action row 放到底部，但仍保持单张横向对象，而不是回到竖卡网格。

### 预览区

预览优先级：

1. 有 `idle` 外观素材时，用 `idle` 作为主预览。
2. 没有 `idle` 但有其他外观素材时，取第一个可用素材。
3. 仅有图库项时，展示最多 4 张 contact sheet。
4. 完全没有图片时，显示低噪音 empty preview。

动态预览策略：

- 第一波只做静态预览，保证稳定落地。
- 第二波在 hover / focus-within 时播放轻量 preview cycle。
- 动画只在当前卡片交互时启动，不让整个列表常驻运动。
- 支持 `prefers-reduced-motion: reduce`，该模式下只显示静态首帧。

preview cycle 可以先用 CSS / JS 定时切换 `previewSources` 中的 `img`，不需要接完整 runtime scheduler。后续如果要复用 runtime preview，应单独评估性能和事件边界。

### Metadata 文案

推荐主 metadata：

```text
{imageCount} 张图片 · {galleryItemCount} 个图库项 · {createdActionGroupCount} 个新增动作组 · {sizeLabel}
```

推荐次 metadata：

```text
{provenanceLabel} · {formatLabels} · {maxImageSizeLabel}
```

来源 label：

- `template-seeded` -> `默认套组`
- `user` -> `本地创建`
- `imported` 且有 packageId -> `导入包`
- `imported` 无 packageId -> `导入套组`

体积 label：

- 有 size：`12.8 MB` / `842 KB`
- size 为 0：`0 KB`
- 无法估算：`未估算大小`

完整度 label：

- `6 / 6 核心素材`
- `3 / 6 核心素材`
- `未配置核心素材`

完整度只用于辅助判断，不阻止切换、导出或删除。

## 交互

- 点击“切换到此套组”仍调用现有 `data-suite-switch` 流程。
- 当前套组的切换按钮保持 disabled，文案为 `当前使用`。
- 更多菜单继续承接 `恢复默认`、`删除套组`。
- 卡片本身可以支持点击选中 / 聚焦，但 MVP 不要让整卡点击直接切换，避免误触。
- 导入完成后继续 focus 新导入套组的 switch action。
- 最近导入套组可短暂显示 `刚刚导入` tag；如果已有 `recentlyImportedSuiteId`，优先复用。

## 实现波次

### Wave 0：文档与设计收口

- 新增本路线文档。
- 明确 `renderPetSuitePanel`、summary 投影和 CSS 的实现边界。
- 不改业务行为。

验收：

- 文档能指导后续实现，不需要再重新讨论页面信息架构。

### Wave 1：摘要投影与静态横向卡

> 进度：2026-06-14 已完成第一阶段实现与验证。新增 `src/console/suite-card-summary.ts` 作为纯 UI 投影，控制台套组页已改为 summary toolbar + 横向 suite asset row list，保留既有导入 / 导出 / 切换 / 菜单 data attributes；体积、格式和最大尺寸仍按 Wave 2 接 installed asset index。

- 新增 `projectPetSuiteCardSummary` 纯函数，建议与 `renderPetSuitePanel` 共置或拆入 `src/console/suite-card-summary.ts`。
- `renderPetSuitePanel` 改用横向 suite row list。
- 用静态 `idle` / contact sheet / empty preview 填充预览区。
- 保留所有现有 data attributes：`data-suite-card`、`data-suite-switch`、`data-suite-menu-trigger`、`data-suite-menu`、`data-suite-action`。
- 更新 CSS：`.pet-console-suite-grid` 改为单列 row list，`.pet-console-suite-card` 改为固定预览列 + 内容列 + 操作列。
- 移除 suite active hero 的 decorative radial gradient。

测试：

- 更新 `src/console/suite-panel.test.ts`，断言横向卡渲染预览、图片数、图库项、来源、完整度。
- 保留菜单、切换、删除、导入测试。
- 新增 summary 投影单测，覆盖默认套组、导入套组、空素材套组。

### Wave 2：体积、格式和尺寸统计

> 进度：2026-06-14 已完成第二阶段实现与验证。bootstrap 现在保留 sanitized installed asset index 并传入控制台渲染模型；`projectPetSuiteCardSummary` 已基于 suite 引用到的 user assets 去重统计 `size`、`mime` 和 `imageSize`，卡片会展示 `PNG` / `WebP` 与最大边尺寸。legacy data URL 仍按 MVP 策略不估算，缺失 index 时继续显示 `未估算大小`。

- 将 installed asset index 或 installed asset registry 作为 summary 输入。
- 对 suite 引用到的 user assets 去重统计 `size`、`mime`、`imageSize`。
- 处理 legacy `appearanceSources` data URL：MVP 可不估算，后续再从 data URL 长度粗略估算。
- 卡片展示 `PNG` / `WebP` 和最大边尺寸。

测试：

- installed asset index 中重复 asset 只统计一次。
- 缺失 asset 不抛错，显示 `未估算大小`。
- imported suite package assets 能显示体积、格式、尺寸。

### Wave 3：Hover 动态预览

> 进度：2026-06-14 已完成第三阶段实现与验证。套组卡片预览区现在会在多预览源时输出最多 6 帧的 cycle track，默认保持静态首帧或 contact sheet，只有 hover / focus-within 时启动 CSS steps 轮播；`prefers-reduced-motion: reduce` 下禁用动画并保持首帧。实现不接 runtime scheduler，不改变卡片尺寸。

- 为卡片预览区增加 hover / focus-within cycle。
- 每张卡最多取 4-6 张预览源。
- 尊重 `prefers-reduced-motion`。
- 动画不得改变卡片尺寸或导致 layout shift。

测试：

- DOM 上有稳定 marker，例如 `data-suite-preview-frame`。
- reduced motion 下不启动 cycle。
- Playwright / Browser QA 观察 hover 后预览变化且不卡顿。

### Wave 4：视觉 QA 与长期文档回填

- 对三档桌面窗口做视觉 QA：
  - `1100x760`
  - `820x620`
  - `560x420`
- 记录 URL、DPR、overflow、最大字号、card-like 节点数、shadow 节点数和人工观察结论。
- 如果实现稳定，回填 `docs/design/control-console-ui-design.md` 或新增更具体的 suite library surface 设计文档。
- 完成后移动本路线到 `docs/development/done/` 并更新 README。

验收：

- 第一眼能识别当前对象是套组库。
- 一屏能比较多个套组。
- active suite、导入、导出、切换、更多菜单都清晰可达。
- 没有卡片套卡片、大面积 hero、装饰性渐变和文字溢出。

## 验收清单

- `npm test`
- `npm run build`
- `npx vitest run src/console/suite-panel.test.ts`
- `npx vitest run src/console/suite-card-summary.test.ts`
- `npx vitest run src/tauri-config.test.ts` 仅在触碰 Tauri 配置时需要，本路线默认不需要。
- 浏览器 QA：`http://localhost:1420/?view=console&section=suite`
- 三档 viewport 无横向溢出：`1100x760`、`820x620`、`560x420`

## QA 记录

- 2026-06-14 Wave 1 浏览器 QA：入口 `http://localhost:1420/?view=console&section=suite`，DPR 1。
- `1100x760`：suite panel mounted，`document/body/main` 均无横向溢出，suite card `800x142`，最大字号 `24px`，card-like 节点 1，shadow 节点 3；当前单套组默认数据展示 empty preview、来源与完整度，主操作集中在 toolbar / row action。
- `820x620`：无横向溢出，suite card `740x170`，最大字号 `24px`，action 区折到内容列下方，未观察到文本重叠。
- `560x420`：无横向溢出，suite card `520x192`，最大字号 `24px`，preview 保持固定尺寸，row action 折到底部，未观察到卡片套卡片或装饰性渐变。
- 2026-06-14 Wave 2 测试 QA：`npx vitest run src/console/suite-card-summary.test.ts src/console/suite-panel.test.ts src/console/app-render-model.test.ts src/bootstrap/default-pet-context.test.ts` 通过；`npm run build` 通过。
- 2026-06-14 Wave 2 浏览器 QA：入口 `http://localhost:1420/?view=console&section=suite`，DPR 1。本机默认数据无 installed assets，页面正确显示 `未估算大小`；`1100x760`、`820x620`、`560x420` 均无横向溢出，最大字号 `24px`，suite card 尺寸分别约 `800x142`、`740x170`、`520x192`。
- 2026-06-14 Wave 3 测试 QA：`npx vitest run src/console/suite-panel.test.ts src/console/suite-card-summary.test.ts` 通过；`npm run build` 通过。DOM 测试覆盖 `data-suite-preview-cycle`、多帧 `data-suite-preview-frame` 与 duplicate frame `aria-hidden`。
- 2026-06-14 Wave 3 浏览器 QA：入口 `http://localhost:1420/?view=console&section=suite`，DPR 1。默认数据无多帧预览源，页面保持静态 empty preview；CSS 源与构建产物包含 hover / focus cycle keyframes 与 `prefers-reduced-motion` 禁用规则；`1100x760`、`820x620`、`560x420` 均无横向溢出，最大字号 `24px`。

## 风险与取舍

- 体积统计依赖 installed asset index；旧的 data URL 或缺失 index 的素材可能无法精确估算。第一波应允许显示 `未估算大小`。
- 动态预览容易制造噪音和性能成本，所以必须延后到静态卡稳定之后，并限制为 hover / focus-within。
- 完整度如果过早做得太复杂，会和动作编辑、开放包格式、Hatch profile 产生耦合。MVP 只统计核心外观槽位。
- 当前导入 review 已有 preview thumbnail，套组安装后是否保存 package preview 是另一个产品问题；本路线先从 suite 当前素材推导预览。

## 后续候选

- 导入包的 `thumbnails/preview.webp` 安装后作为 suite preview metadata 保存。
- 套组列表支持排序：最近导入、名称、体积、完整度。
- 增加筛选：默认 / 本地创建 / 导入 / Hatch。
- 为每个套组显示最近编辑时间，需要先定义 suite metadata 持久化边界。
- 卡片右侧增加“打开动作编辑”快捷入口，但需要避免和切换主路径抢层级。
