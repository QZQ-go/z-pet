# Product Trust and Recovery Roadmap

> 类型：development task plan
> 创建日期：2026-05-24
> 状态：active
> 关联 issue：`docs/issue/2026-05-16-ai-chat-diagnostic-history-gap.md`、`docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md`
> 关联长期文档：`docs/product/桌宠套组产品说明.md`、`docs/product/桌宠素材编辑流程.md`、`docs/architecture/ai/ai-gateway.done.md`、`docs/architecture/state/pet-suite-profile-boundary.done.md`、`docs/architecture/state/pet-suite-gallery-space.done.md`

## 背景

`z-pet` 当前已经从早期原型进入“功能链路大体成立，但产品可信度还需要补强”的阶段。

AI provider、聊天窗口、动作 tool-call、桌宠套组、套组图库、导入导出和动作编辑等主线都已经有第一层落地。下一阶段不应优先继续横向扩更多高级能力，而应把已有能力打磨成用户和开发者都能信任的桌面产品体验。

当前最明显的两个缺口是：

- AI 聊天失败时，用户只能看到简化错误文案，开发者无法从聊天历史判断真实失败原因；
- 导入、切换、删除、替换素材、恢复默认等关键操作虽然已有护栏，但整体还没有形成统一的“可诊断、可恢复、可解释”体验。

这份文档把这两个方向纳入 `docs/development/`，用于指导后续分波次开发。

## 目标

- 让 AI 聊天失败保留脱敏诊断证据，降低 provider / credential / route 排查成本。
- 让用户关键操作在失败、误操作或数据异常时尽量保持原状、给出解释，并提供可恢复路径。
- 让桌宠套组、图库、动作编辑和 AI 聊天在错误处理上形成一致产品气质：简洁提示给用户，足够诊断信息留给本机。
- 优先修补现有高频链路，不扩展新的大型 AI 能力、社区能力或素材市场能力。

## 非目标

- 不把聊天窗口改成通用 AI 调试工作台。
- 不在普通聊天 UI 中展示 provider 原始响应、完整请求 payload、API key、Authorization header 或包含 secret 的 URL。
- 不自动合并、删除或重写历史重复 imported suite 数据。
- 不把底层 storage-level dedupe 当成套组重复治理的默认方案。
- 不为每个轻量操作都增加重确认弹窗；恢复能力应服务清晰和安心，而不是制造阻力。
- 不改变桌宠套组导出时的敏感信息边界。

## 设计原则

### 用户可见层保持简单

失败文案应告诉用户当前能做什么，例如检查连接、重试、恢复默认或查看设置。不要把内部 provider、route、HTTP 状态和凭据来源直接塞进普通错误气泡。

### 本机诊断层保留证据

本机历史、诊断摘要或设置页排障入口可以保存脱敏 metadata。它应足够回答：

- 当前使用的是哪个 provider、model、apiFormat 和 endpoint kind；
- credential 是连接级保存、环境变量 fallback，还是缺失；
- 错误发生在连接测试、聊天请求、stream 解析、导入解析、素材安装还是保存阶段；
- 操作失败前后是否修改了用户现有 suite、gallery membership 或 chat history。

### 恢复路径优先保守

恢复能力应优先保证“不破坏当前用户作品”。对于不确定是否重复、是否无引用、是否可清理的数据，只提供预览和人工选择，不做启动时自动清理。

### 先修高频闭环

优先覆盖下面这些用户真正会反复遇到的路径：

- AI 聊天连接失败、模型不可用、凭据缺失；
- `.zpet` 导入失败或重复导入；
- 图库素材被引用时删除；
- 动作素材替换失败或恢复默认；
- 切换 suite 后状态投影不一致。

## 波次 0：文档入轨与边界固定

状态：active。

目标：

- 把“AI 失败诊断”和“关键操作可恢复”作为下一阶段开发主题纳入 development。
- 明确短期不继续扩大型 AI 新能力，而是先补产品可信度。
- 明确历史重复 imported suite 治理仍按保守、可预览、可恢复原则推进。

验收：

- 本文档进入 `docs/development/README.md` 的 Active 列表。
- 后续实现前可直接从本文档拆出波次任务，不需要重新判断产品方向。

完成后回填：

- 暂不回填长期架构文档；等具体波次落地后同步对应 architecture / product 文档。

## 波次 1：AI chat-failed 写入脱敏历史 metadata

状态：done（2026-06-01）。

目标：

- 已修复 `docs/issue/2026-05-16-ai-chat-diagnostic-history-gap.md` 中的第一层缺口。
- 聊天失败时，assistant failure message 仍展示简洁用户文案，但历史记录保留最小诊断字段。

已落地：

- `AiChatFailedEvent` 已携带 `messageId`、`providerId`、`modelId` 和 `apiFormat` 低敏字段。
- `chat-failed` 分支持久化 assistant failure message 时会写入 `{ errorCode, providerId, modelId, apiFormat }` metadata。
- 失败消息继续 `includeInAiHistory: false`，不会进入后续 AI 请求上下文。
- `ConversationStore.getAiFailureDiagnostics()` 与 native `chat_get_ai_failure_diagnostics` 已能按低敏 metadata 聚合失败摘要。
- 当前已落地 metadata 字段：

```ts
{
  providerId,
  modelId,
  apiFormat,
  errorCode: event.error,
}
```

仍待波次 2 扩展的字段：

```ts
{
  baseURLOrigin,
  statusCode,
  credentialSource,
  endpointKind,
  failureStage: "chat-request",
}
```

代码入口：

- `src/chat/`
- `src/ai/ai-chat-events.ts`
- `src/ai/ai-gateway.ts`
- `src/ai/ai-tauri-text-chat-runner.ts`
- `src/chat/pet-chat-history-store.ts`

验收：

- [x] 聊天失败后，`ConversationStore` 中对应 assistant failure message 至少包含 provider、model、apiFormat 和 errorCode。
- [x] 失败消息继续 `includeInAiHistory: false`，不会进入后续 AI 请求上下文。
- [x] 旧聊天历史没有 metadata 时仍能正常渲染。
- [x] 测试覆盖 `chat-failed` metadata 写入、旧历史兼容和 secret 不入历史。
- [ ] native provider route 的 endpointKind、credentialSource、redacted baseURL 和 statusCode 仍需波次 2 的 provider-neutral diagnostic summary 支持。

建议验证：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-history-store.test.ts src/ai/ai-gateway.test.ts
npm run build
```

完成后回填：

- 已更新 `docs/issue/2026-05-16-ai-chat-diagnostic-history-gap.md` 的 Phase 1 状态。
- 已同步 `docs/architecture/ai/ai-chat-runtime-events.done.md` 的 `chat-failed` 低敏字段与 Chat History Persistence 边界。

## 波次 2：Native chat failure 统一诊断摘要

目标：

- 让连接测试和真实聊天请求的失败诊断使用同一套脱敏字段和错误分类。
- 降低“连接测试成功但聊天失败”或“错误类别过粗”时的排查成本。

建议改动：

- 在 native text chat runner 返回错误时携带 provider-neutral diagnostic summary。
- summary 字段应尽量复用 `AiConnectionDiagnostic` 的脱敏规则。
- 前端 AI Gateway 把 native diagnostic summary 转成 `chat-failed` event metadata。
- 继续禁止 provider 原始 response body、Authorization header、API key 和完整请求 payload 进入 UI 或历史。

建议字段：

```ts
type AiChatFailureDiagnosticSummary = {
  providerId: string
  modelId: string
  apiFormat?: string
  endpointKind?: string
  baseURLOrigin?: string
  credentialSource?: string
  statusCode?: number
  errorKind: string
  failureStage: "credential" | "request-build" | "chat-request" | "stream-parse"
}
```

代码入口：

- `src-tauri/src/commands/ai.rs`
- `src/ai/ai-tauri-text-chat-runner.ts`
- `src/ai/ai-default-connection-test-runner.ts`
- `src/ai/ai-gateway.ts`

验收：

- OpenAI-compatible / OpenAI / Anthropic / Gemini native route 的聊天失败能提供脱敏 diagnostic summary。
- SDK fallback route 失败时至少保留 provider、model、apiFormat、errorKind。
- 连接测试和聊天失败的错误类别不会互相漂移到不可解释状态。
- 测试覆盖 401/403、404/model unavailable、unsupported capability、stream parse failure 等代表性路径。

建议验证：

```bash
npx vitest run src/ai/ai-tauri-text-chat-runner.test.ts src/ai/ai-gateway.test.ts src/ai/ai-default-connection-test-runner.test.ts
npm run build
```

完成后回填：

- 更新 `docs/issue/2026-05-16-ai-chat-diagnostic-history-gap.md` 的 Phase 2 状态。
- 若 Rust command 返回结构变化，更新 `docs/architecture/ai/ai-gateway.done.md` 与 `docs/architecture/ai/ai-credential-boundary.done.md`。

## 波次 3：最近失败诊断入口

目标：

- 给开发者和高级用户一个本机可见的最近失败诊断入口。
- 普通聊天仍保持低噪音，诊断详情优先出现在 AI 设置或本机诊断区域。

建议改动：

- 在 AI 设置页展示最近一次聊天失败诊断摘要。
- 支持复制脱敏诊断文本，便于排查 issue。
- 如果暂无失败，入口保持空态，不制造常驻警告。
- 如果失败来自旧历史或 metadata 不完整，显示“缺少详细诊断”的兼容提示。

代码入口：

- `src/console/ai-settings.ts`
- `src/console/ai-settings-panel.ts`
- `src/chat/pet-chat-history-store.ts`
- `src/console/ai-settings-state.ts`

验收：

- 最近失败诊断能从本机状态或聊天历史中读取并展示。
- 复制内容不包含 key、Authorization、完整 URL query、provider 原始 body。
- 用户修复连接并成功聊天后，诊断状态不会继续误导用户。
- 设置页窄窗口下诊断内容不撑破布局。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/console/ai-settings-state.test.ts src/chat/pet-chat-history-store.test.ts
npm run build
```

完成后回填：

- 更新 `docs/issue/2026-05-16-ai-chat-diagnostic-history-gap.md` 的 Phase 3 状态。
- 若 UI 入口成为长期产品能力，补充 `docs/product/AI桌宠聊天产品说明.md`。

## 波次 4：关键操作可恢复性审计

目标：

- 先审计再动手，列出当前高频操作的失败前后状态、用户反馈、可恢复路径和测试缺口。
- 避免把“可恢复体验”做成零散弹窗。

审计范围：

- `.zpet` 导入：无效文件、版本不兼容、重复导入、部分素材安装失败；
- suite 管理：切换、复制、删除、恢复默认；
- 图库：上传失败、重命名、删除 locked / active 素材、orphan GC 入口；
- 动作编辑：替换素材失败、恢复默认、动作模板不兼容、时长输入非法；
- AI 聊天：发送失败、重试、重新生成、编辑后分支。

输出建议：

- 在本文档追加一张操作矩阵，或拆出独立 development 文档。
- 每个操作至少记录：
  - 失败是否保持原状态；
  - 用户看见什么反馈；
  - 是否有恢复或重试入口；
  - 是否有测试覆盖；
  - 是否需要更新长期 product / architecture 文档。

验收：

- 形成一份可执行的操作矩阵。
- 至少选出 3 个下一波优先修复项。
- 不在审计阶段做大范围代码重构。

建议验证：

```bash
npm test
npm run build
```

完成后回填：

- 如果审计确认某个长期产品预期缺失，同步对应 `docs/product/`。
- 如果审计发现状态边界不清，同步对应 `docs/architecture/`。

## 波次 5：Suite / gallery 操作的保守恢复路径

目标：

- 优先改善套组和图库这条“用户作品资产”链路的安全感。
- 让用户在导入、删除和清理时知道自己不会无意破坏已有桌宠。

建议改动：

- `.zpet` 导入失败时确认不会改变 active suite、suite library、gallery membership 或 app data asset store；若已有部分安装文件，应继续清理本次写入。
- 重复导入时继续保持幂等护栏，并把“已存在相同套组”反馈给用户，而不是静默无感。
- 删除 gallery item 时继续只删除当前 suite membership；如果 locked，说明被哪个动作组或 appearance slot 引用。
- orphan GC 或历史重复数据清理只作为显式维护入口，不在启动时自动执行。
- 如果未来重启重复 imported suite 清理，必须先提供预览、保留、忽略和可恢复策略。

代码入口：

- `src/suite/`
- `src/gallery/`
- `src/console/gallery-panel.ts`
- `src/console/suite-panel.ts`
- `src/asset-store/`
- `src-tauri/src/commands/suite_package.rs`
- `src-tauri/src/commands/gallery_import.rs`
- `src-tauri/src/commands/app_data_assets.rs`

验收：

- 导入失败不会破坏用户当前 active suite。
- 重复导入同内容包不会追加重复可见 suite / gallery membership，并有可理解反馈。
- 删除 locked gallery item 时，用户能理解为什么不能删，以及下一步应解除哪个引用。
- 任何清理历史重复数据的入口都必须可预览、保守、可取消。

建议验证：

```bash
npx vitest run src/console/suite-panel.test.ts src/console/gallery-panel.test.ts src/suite/pet-suite-package-import.test.ts src/suite/pet-suite-package-export.test.ts
npm run build
```

完成后回填：

- 更新 `docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md` 中对应剩余项状态。
- 如果 suite / gallery 恢复路径成为长期产品能力，补充 `docs/product/桌宠套组产品说明.md` 与 `docs/product/桌宠素材编辑流程.md`。

## 波次 6：动作编辑的失败保持与恢复默认体验

目标：

- 让动作编辑里的局部 authoring 操作更稳定：失败不改变当前动作，恢复默认语义清晰，输入非法可修正。

建议改动：

- 素材替换失败时保持当前动作组原素材，并给出轻量 toast。
- 恢复默认应明确只恢复当前动作组的素材或设置，不误伤其他动作组。
- 动作模板不兼容时展示结构化原因，不把保存失败留成沉默状态。
- 时长输入非法时就地修正或阻止保存，并保持 runtime preview 不崩。

代码入口：

- `src/console/action-editor*.ts`
- `src/suite/pet-action-editor-model.ts`
- `src/runtime/pet-motion-contract.ts`
- `src/styles/action-editor.css`

验收：

- 替换素材失败、恢复默认、非法时长和模板不兼容都有测试覆盖。
- 失败后当前 action group snapshot 不被半更新。
- runtime preview 与 action editor preview 对恢复后的状态保持一致。

建议验证：

```bash
npx vitest run src/console/action-editor-panel.test.ts src/console/action-editor-card.test.ts src/console/action-editor-preview.test.ts src/suite/pet-action-editor-model.test.ts
npm run build
```

完成后回填：

- 若恢复默认或失败反馈语义变化，更新 `docs/product/桌宠素材编辑流程.md`。
- 若模板兼容 contract 变化，更新 `docs/architecture/runtime/pet-action-group-contract.done.md`。

## 风险与注意事项

- 诊断信息过少会继续无法排查，过多则可能泄露隐私；默认只保存脱敏摘要。
- provider 错误类别不应直接等同用户文案；内部 errorKind 可以细，用户文案可以简。
- suite / gallery 恢复不能把“文件内容相同”误判为“同一只桌宠作品”。
- 可恢复体验不等于每步都确认；优先做失败不破坏、操作可重试、危险操作可预览。
- 文档完成不代表 architecture 已变化；每个波次落地后再按事实回填长期文档。

## 推荐优先级

短期优先顺序：

1. 波次 2：native chat failure 统一诊断摘要。
2. 波次 4：关键操作可恢复性审计。
3. 波次 5：suite / gallery 操作保守恢复路径。
4. 波次 6：动作编辑失败保持与恢复默认体验。
5. 波次 3：最近失败诊断入口，可在波次 2 或操作恢复审计后择机穿插。
