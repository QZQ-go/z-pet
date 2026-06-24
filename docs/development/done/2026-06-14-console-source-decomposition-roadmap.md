# Console Source Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-06-14
> 状态：done
> 长期事实源：`docs/design/control-console-ui-design.md`、`docs/design/ui-governance.md`、`docs/architecture/codebase-organization.done.md`
> 目标代码：`src/styles/console*.css`、`src/console/action-editor.ts`、`src/console/ai-settings.ts`、`src/console/ai-settings-panel.ts`

## 背景

控制台已经成为当前最大的前端 surface。代码体检显示：

- `src/console/` 约 28k 行，是最大前端域。
- `src/styles/console.css` 拆分前约 2400 行，同时承接控制台壳层、AI 设置、divider 预览、traits / persona、suite / hatch review 等多个 surface。
- `src/console/action-editor.ts` 约 2100 行，混合 preview lifecycle、picker、material pool、custom action group form、action card list 和 trigger field。
- `src/console/ai-settings.ts` 与 `src/console/ai-settings-panel.ts` 分别承接 AI 设置 markup 和 interactions，后续小改动容易需要读取整个 provider / model / diagnostics / form flow。

当前路线只做结构拆分，不改变控制台产品行为、DOM contract、CSS selector、可见文案、AI provider 语义或动作编辑数据模型。

## 目标

- 把控制台样式按 surface lane 拆分，降低 Agent 查找成本。
- 保留 `console.css` 作为控制台 shell、导航、通用 section 和 summary row 样式。
- 为后续 action editor 与 AI settings TypeScript 拆分记录安全波次。
- 每一波都能单独验证，避免把视觉、交互和数据模型行为混进同一轮。

## 非目标

- 不重做控制台 UI 视觉。
- 不修改 action editor、AI settings 或 suite panel 的用户行为。
- 不迁移到框架组件或引入新的 UI 库。
- 不把 shared primitive、adapter 和 surface-specific CSS 混成新的大文件。
- 不删除历史兼容入口或改动 Tauri 窗口行为。

## Wave 0：控制台 CSS Surface 分片

状态：done。

目标：

- `console.css` 只保留控制台壳层、导航、通用 panel / section / summary / slider grid。
- 新增 `console-ai-settings.css` 承接 `.pet-ai-*` 与 AI 设置表单响应式规则。
- 新增 `console-divider.css` 承接 divider preview / editor 样式。
- 新增 `console-traits.css` 承接 traits / persona preview 与 inspector 样式。
- 新增 `console-suite.css` 承接 suite toolbar、hatch review、suite list card 与 suite 响应式规则。
- 新增 `console-responsive.css` 保留原 `console.css` 尾部响应式覆盖顺序，避免 feature 分片提前改写 cascade。

验收：

```bash
npx vitest run src/styles.test.ts src/styles-console.test.ts
npm run build
```

阶段记录：

- 2026-06-14：已在当前代码中完成 CSS surface 分片，`console.css` 收窄为控制台 shell / navigation / 通用 panel / section / summary / slider grid；AI settings、divider、traits、suite 与 responsive 覆盖已进入对应 `console-*.css` 分片。
- 已验证：`npx vitest run src/styles.test.ts src/styles-console.test.ts`。

## Wave 1：Action Editor 渲染与交互分片

状态：done。

建议落点：

- `src/console/action-editor-preview-lifecycle.ts`
- `src/console/action-editor-picker.ts`
- `src/console/action-editor-material-pool.ts`
- `src/console/action-editor-custom-group-form.ts`
- `src/console/action-editor-action-card-list.ts`
- `src/console/action-editor-trigger-field.ts`

边界：

- 保持现有 exported helper 名称或通过 `action-editor.ts` re-export，避免测试和调用方一次性大改。
- 不改变 DOM class、data attribute、pagination、trigger matching 或 preview once lifecycle。
- 每次只移动一个职责块，补跑对应 action editor 测试。

建议验证：

```bash
npx vitest run src/console/action-editor-panel.test.ts src/console/action-editor-card.test.ts src/console/action-editor-create-group-panel.test.ts src/styles-action-editor.test.ts
```

阶段记录：

- 2026-06-14：已拆出 `src/console/action-editor-preview-lifecycle.ts`，`action-editor.ts` 继续 re-export `createActionEditorOncePreviewLifecycleController` 与 `ActionEditorOncePreviewLifecycleController`，调用方无需一次性改导入路径。
- 2026-06-14：已拆出 `src/console/action-editor-picker.ts`，承接 picker view model、图片项解析、picker markup 与 picker DOM interactions；`action-editor.ts` 继续 re-export 既有 picker helper，保持调用方兼容。
- 2026-06-14：已拆出 `src/console/action-editor-material-pool.ts`，承接素材池 catalog、素材项渲染和素材池管理页 markup；`action-editor.ts` 继续 re-export `renderActionEditorMaterialPoolPage`。
- 2026-06-14：已拆出 `src/console/action-editor-custom-group-form.ts`，承接新增动作组 draft 类型、图片选择子页、表单 markup 与 slot/template option helper；`action-editor.ts` 继续 re-export 既有新增动作组 helper。
- 2026-06-14：已拆出 `src/console/action-editor-action-card-list.ts`，承接动作组列表筛选、分页、卡片 markup、状态标签与素材池摘要；`action-editor.ts` 继续 re-export 列表 public helper。
- 2026-06-14：已拆出 `src/console/action-editor-trigger-field.ts`，承接 trigger token 分类、触发匹配与触发方式字段 markup；卡片列表仅组合触发 tag 与字段渲染。
- 同步修复 / 回填 action editor 现有测试漂移：create-group 子页交互挂载不再依赖列表页入口按钮；无图库时新增动作组提交不会写入空 `imageSrc`；测试断言更新为当前 default suite bundled asset 投影事实。
- 已验证：`npx vitest run src/console/action-editor-preview.test.ts src/console/action-editor-panel.test.ts src/console/action-editor-card.test.ts src/console/action-editor-create-group-panel.test.ts src/styles-action-editor.test.ts`、`npx tsc --noEmit`。

## Wave 2：AI Settings Markup 分片

状态：done。

建议落点：

- `src/console/ai-settings-diagnostics.ts`
- `src/console/ai-settings-configuration-card.ts`
- `src/console/ai-settings-form-dialog.ts`
- `src/console/ai-settings-model-selector.ts`
- 未单独新增 `ai-settings-panel-render.ts`；页面组合入口继续由 `src/console/ai-settings.ts` 承接，跨渲染 helper 进入 `src/console/ai-settings-render-utils.ts`

边界：

- `renderAiSettingsPanel` 继续作为 public render surface。
- 不改变 provider card grouping、model option collection、diagnostic redaction、credential policy copy 或 form feedback 语义。
- 先拆纯 render / formatter helper，再拆依赖完整 snapshot 的 dialog 逻辑。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-settings-store.test.ts src/styles-console.test.ts
```

阶段记录：

- 2026-06-14：已拆出 `src/console/ai-settings-diagnostics.ts` 与 `src/console/ai-settings-render-utils.ts`；连接诊断、聊天动作诊断、最近聊天失败诊断、已保存连接诊断，以及跨 AI 设置渲染共享的服务名 / model route / API format / credential surface helper 已离开 `ai-settings.ts`，`ai-settings.ts` 继续 re-export 既有 diagnostics public helper。
- 2026-06-14：已拆出 `src/console/ai-settings-model-selector.ts` 与 `src/console/ai-settings-configuration-card.ts`；默认模型 selector / select menu、远端模型刷新提示、配置卡片分组与卡片 markup 已离开 `ai-settings.ts`。
- 2026-06-14：已拆出 `src/console/ai-settings-form-dialog.ts`；服务商选择、连接表单、模型管理 dialog、测试保存 blocker、表单反馈和模型管理页 markup 已离开 `ai-settings.ts`，`renderAiSettingsPanel` 仅保留页面组合入口。
- 已验证：`npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-settings-store.test.ts src/styles-console.test.ts`、`npx tsc --noEmit`。

## Wave 3：AI Settings Interaction 分片

状态：done。

建议落点：

- `src/console/ai-settings-form-draft.ts`
- 未单独新增 `ai-settings-dialog-interactions.ts`；表单 draft / 连接测试 / 模型管理 helper 分别进入下方已落地模块
- `src/console/ai-settings-model-manager-interactions.ts`
- `src/console/ai-settings-connection-test-actions.ts`

边界：

- `mountAiSettingsPanelInteractions` 继续作为 interactions public entry。
- 不改变 test/save block、remote model discovery、manual model parsing、credential save / clear、default model selection 或 toast 行为。
- 避免把 interaction 拆分和 markup 重排混在同一提交。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/console/app.test.ts
```

阶段记录：

- 2026-06-14：已拆出 `src/console/ai-settings-form-draft.ts`，承接表单 draft 读取、API format guard、模型列表解析、配置读取、配置快照转换、配置 draft 创建、credential policy 与 model discovery 解析 helper；`mountAiSettingsPanelInteractions` 继续作为唯一 public interactions 入口。
- 2026-06-14：已复用 `src/console/select-menu.ts` 的共享 select menu 交互能力，承接默认模型与配置卡片自定义 select menu 的打开、关闭、键盘与选项同步逻辑。
- 2026-06-14：已拆出 `src/console/ai-settings-connection-test-actions.ts` 与 `src/console/ai-settings-model-manager-interactions.ts`，承接连接测试 snapshot / 失败诊断构造，以及模型元数据、默认模型、推荐/远端/手动模型选择和单模型 API format override helper；`ai-settings-panel.ts` 保留事件编排与 store 状态同步入口。
- 已验证：`npx vitest run src/console/ai-settings-panel.test.ts src/console/app.test.ts`、`npx tsc --noEmit`。

## 完成条件

- `console.css` 不再承接大型 feature-specific selector 家族。
- `action-editor.ts` 保留 aggregator / re-export 或小型组合职责，主要 feature helper 已按职责拆出。
- `ai-settings.ts` 与 `ai-settings-panel.ts` 分别收窄到 render / interaction 入口，复杂 helper 已进入共置模块。
- `docs/architecture/codebase-organization.done.md` 如需更新代码地图，应在最后一波完成后回填。
