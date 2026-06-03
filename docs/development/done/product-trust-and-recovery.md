# Product Trust and Recovery Roadmap

> 类型：development task plan
> 创建日期：2026-05-24
> 状态：done（2026-06-02；Wave 0-6 已完成并完成长期产品 / 架构 / issue 文档回填）
> 关联 issue：`docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md`、`docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md`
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

状态：done（2026-05-24）。

目标：

- 把“AI 失败诊断”和“关键操作可恢复”作为下一阶段开发主题纳入 development。
- 明确短期不继续扩大型 AI 新能力，而是先补产品可信度。
- 明确历史重复 imported suite 治理仍按保守、可预览、可恢复原则推进。

验收：

- 本文档进入 `docs/development/README.md` 的 Active 列表。（已完成；收尾后移入 Done）
- 后续实现前可直接从本文档拆出波次任务，不需要重新判断产品方向。

完成后回填：

- 暂不回填长期架构文档；等具体波次落地后同步对应 architecture / product 文档。

## 波次 1：AI chat-failed 写入脱敏历史 metadata

状态：done（2026-06-01）。

目标：

- 已修复 `docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md` 中的第一层缺口。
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
- [x] native provider route 的 endpointKind、credentialSource、redacted baseURL 和 statusCode 已由波次 2 的 provider-neutral diagnostic summary 支持。

建议验证：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-history-store.test.ts src/ai/ai-gateway.test.ts
npm run build
```

完成后回填：

- 已更新 `docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md` 的 Phase 1 状态。
- 已同步 `docs/architecture/ai/ai-chat-runtime-events.done.md` 的 `chat-failed` 低敏字段与 Chat History Persistence 边界。

## 波次 2：Native chat failure 统一诊断摘要

状态：done（2026-06-02；native command、TS runner、Gateway event、聊天历史 metadata 与 SQLite 失败摘要均已接入 provider-neutral diagnostic summary）。

目标：

- 让连接测试和真实聊天请求的失败诊断使用同一套脱敏字段和错误分类。
- 降低“连接测试成功但聊天失败”或“错误类别过粗”时的排查成本。

建议改动：

- 在 native text chat runner 返回错误时携带 provider-neutral diagnostic summary。（已落地）
- summary 字段应尽量复用 `AiConnectionDiagnostic` 的脱敏规则。（已落地）
- 前端 AI Gateway 把 native diagnostic summary 转成 `chat-failed` event metadata。（已落地）
- 继续禁止 provider 原始 response body、Authorization header、API key 和完整请求 payload 进入 UI 或历史。（已覆盖）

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

- [x] OpenAI-compatible / Anthropic / Gemini native route 的聊天失败能提供脱敏 diagnostic summary；OpenAI-compatible Responses 与 chat-completions 路线覆盖了 statusCode 传播。
- [x] SDK fallback route 失败时至少保留 provider、model、apiFormat、errorKind。
- [x] 连接测试和聊天失败的错误类别共享 `AiChatErrorKind` 与 endpoint/baseURL redaction 语义。
- [x] 测试覆盖 401 / model unavailable / unsupported capability / native structured summary / secret 不入历史等代表性路径。

建议验证：

```bash
npx vitest run src/ai/ai-tauri-text-chat-runner.test.ts src/ai/ai-gateway.test.ts src/ai/ai-default-connection-test-runner.test.ts
npm run build
```

完成后回填：

- 已更新 `docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md` 的 Phase 2 状态。
- 已更新 `docs/architecture/ai/ai-gateway.done.md` 与 `docs/architecture/ai/ai-credential-boundary.done.md` 的 native chat failure diagnostic contract。

## 波次 3：最近失败诊断入口

状态：done（2026-06-02；AI 设置页已展示最近聊天失败摘要，支持脱敏复制、空态和旧 metadata 兼容提示）。

目标：

- 给开发者和高级用户一个本机可见的最近失败诊断入口。
- 普通聊天仍保持低噪音，诊断详情优先出现在 AI 设置或本机诊断区域。

建议改动：

- 在 AI 设置页展示最近一次聊天失败诊断摘要。（已落地）
- 支持复制脱敏诊断文本，便于排查 issue。（已落地）
- 如果暂无失败，入口保持空态，不制造常驻警告。（已落地）
- 如果失败来自旧历史或 metadata 不完整，显示“缺少详细诊断”的兼容提示。（已落地）

代码入口：

- `src/console/ai-settings.ts`
- `src/console/ai-settings-panel.ts`
- `src/chat/pet-chat-history-store.ts`
- `src/console/ai-settings-state.ts`

验收：

- [x] 最近失败诊断能从本机状态或聊天历史中读取并展示。
- [x] 复制内容不包含 key、Authorization、完整 URL query、provider 原始 body。
- [x] 诊断以“最近历史失败”呈现，不作为当前连接实时告警。
- [x] 设置页诊断内容沿用 details / summary grid，不撑破布局。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/console/ai-settings-state.test.ts src/chat/pet-chat-history-store.test.ts
npm run build
```

完成后回填：

- 已更新 `docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md` 的 Phase 3 状态。
- 已补充 `docs/product/AI桌宠聊天产品说明.md` 的 AI 设置诊断入口语义。

## 波次 4：关键操作可恢复性审计

状态：done（2026-06-02；只读审计已形成操作矩阵和下一波优先修复项）。

目标：

- 已先审计再动手，列出当前高频操作的失败前后状态、用户反馈、可恢复路径和测试缺口。
- 避免把“可恢复体验”做成零散弹窗。

审计范围：

- `.zpet` 导入：无效文件、版本不兼容、重复导入、部分素材安装失败；
- suite 管理：切换、复制、删除、恢复默认；
- 图库：上传失败、重命名、删除 locked / active 素材、orphan GC 入口；
- 动作编辑：替换素材失败、恢复默认、动作模板不兼容、时长输入非法；
- AI 聊天：发送失败、重试、重新生成、编辑后分支。

审计矩阵：

| 高频操作 | 当前状态保持 | 用户反馈 | 恢复 / 重试入口 | 测试覆盖 | 后续文档 |
|---|---|---|---|---|---|
| `.zpet` 导入失败 / 无效包 | 是；UI 不替换 preferences，导入层安装失败会 rollback 本次写入资产 | 当前多为“导入失败”泛化 toast | 用户只能重新选择文件导入 | 有：导入失败不切 active、无效 archive、安装失败 rollback | 暂不需要，等错误分类产品化后回填 product |
| `.zpet` 重复导入 | 是；不追加重复 suite / gallery membership | 当前仍偏“套组已导入”，不能表达“已存在” | 无查看已有套组或保留现状入口 | 有：同内容包不重复追加 | 需在 suite / gallery 产品文档补“重复导入反馈” |
| suite 切换 | 是；直接设置 active suite，失败路径不明显 | 成功 toast | 用户可再次切换回原 suite | 有基础切换测试 | 若补投影一致性规则，再回填 architecture state |
| suite 复制 | service 层有 `duplicateActiveSuite`，主面板未见显式入口 | 当前 surface 无 | 当前 surface 无 | service 层有复制独立性测试 | 若产品确认需要入口，回填套组产品说明 |
| suite 删除 | 有确认；默认 / 最后 suite 不可删，删除 active 会 fallback | 成功 toast | 无撤销，只能重新导入或添加默认 | 有确认、取消、active fallback 测试 | 需补“删除不可撤销 / fallback”产品说明 |
| suite 恢复默认 | 会重建 active template suite，并清 picker / menu 选择 | 成功 toast | 无预览 / 撤销 | 有面板测试 | 需明确恢复默认影响范围 |
| gallery 上传失败 | 风险较高；`FileReader` / Promise 失败路径缺显式 catch，可能没有用户反馈 | 无明确 toast | 用户只能重选文件 | 主要覆盖上传成功 / 持久化 | 先修代码，再回填素材编辑流程 |
| gallery 重命名 | 详情预览窗口支持 `userImageName` 保存，主 gallery panel 不是入口 | 详情页内反馈 | 可再次编辑或清空 | 有 preview app 和 service 测试 | 暂不需要 |
| gallery 删除 locked / active | 是；按钮 disabled，locked badge / hint 提醒解除引用后可删除 | title + hint，但缺具体引用来源 | 去动作编辑解除引用 | 有 locked 标记、禁删、解释测试 | 需补“引用保护”产品说明 |
| gallery 删除 unlocked | 只删除当前 suite membership，不删除底层资产 | 当前无明显 toast | 无撤销 | 有删除测试 | 需补“从当前套组移除”语义 |
| gallery orphan GC | 未见显式入口 | 无 | 无 | 无 | 后续若新增，只能做预览式维护入口 |
| 动作素材替换失败 | 是；picker apply 失败后保持原素材并留在 picker | 有外部 toast 设计，但测试主要验证状态保持 | 可重新选择素材 | 有外部偏好变化后 apply 失败保持 picker / 原值测试 | 需补素材编辑失败反馈说明 |
| 动作恢复默认 | 是；仅当前 action group 图片或 created group asset 回默认 | toast “已恢复默认图片” | 可重新选择素材 | 有 toast 和状态测试 | 需明确“当前动作组图片” |
| 动作模板不兼容 / 失效 | 模型层降级为 fallback，可读 summary 保留 reason | UI 可展示 fallback reason，但不是强提醒 | 选择有效模板可恢复 | 有 invalid selected id recoverable 测试 | 若提示产品化，回填动作编辑产品说明 |
| 动作非法时长 | 当前通过 `clampRestDurationMs(Number(value))` 静默修正 | 多数情况下只有保存成功 toast | 用户可再次调整 | 有正常保存、去重 toast、clamp 间接覆盖 | 需补输入修正规则 |
| AI 聊天发送失败 | 是；用户消息保留，assistant failure `includeInAiHistory=false` | 脱敏错误文案 | failure message 上有“重试” | 有 recoverable failure、metadata、错误不进下次请求测试 | 已回填 AI chat runtime events，后续波次 2 再补 summary |
| AI 重试 | 是；回到失败消息 parent 重新请求 | 失败文案会被新回复替换在当前分支视图 | “重试”按钮 | 有失败 copy 不进入下次请求测试 | 暂不需要 |
| AI 重新生成 | 是；旧回复保留为 sibling branch，新回复成为当前 | 分支切换器显示当前位置 | “重新生成”按钮 + 分支切换 | 有 regenerate 测试 | 暂不需要 |
| AI 编辑分支 | 是；旧问答保留为 sibling branch，新问题新回复成为当前 | 分支切换器 | 编辑按钮 + 分支切换 | 有 edit branch 测试 | 暂不需要 |

下一波优先修复项：

1. P0：补 gallery 上传失败 catch / toast / 测试，确保失败不产生半状态。
2. P1：让 `.zpet` 重复导入返回或展示 duplicate 状态，不再误报“套组已导入”。
3. P1：补动作编辑非法时长与素材替换失败的明确用户反馈和测试断言。
4. P2：补 gallery 删除 unlocked 的“从当前套组移除”反馈，并考虑轻量撤销。
5. P2：补 locked gallery item 的具体引用来源提示。

验收：

- [x] 形成一份可执行的操作矩阵。
- [x] 至少选出 3 个下一波优先修复项。
- [x] 不在审计阶段做大范围代码重构。

建议验证：

```bash
npm test
npm run build
```

完成后回填：

- 审计本身暂不改变长期 product / architecture 文档事实。
- 后续修复 gallery 上传失败、重复导入反馈、删除语义或动作编辑输入反馈时，再同步对应 `docs/product/桌宠套组产品说明.md`、`docs/product/桌宠素材编辑流程.md` 或相关 state / asset architecture 文档。

## 波次 5：Suite / gallery 操作的保守恢复路径

状态：done（2026-06-02；gallery 上传失败反馈、unlocked 删除反馈、重复 `.zpet` 导入 duplicate 反馈、locked 具体引用来源和历史清理边界均已落地）。

目标：

- 优先改善套组和图库这条“用户作品资产”链路的安全感。
- 让用户在导入、删除和清理时知道自己不会无意破坏已有桌宠。

建议改动：

- `.zpet` 导入失败时确认不会改变 active suite、suite library、gallery membership 或 app data asset store；若已有部分安装文件，应继续清理本次写入。
- 重复导入时继续保持幂等护栏，并把“已存在相同套组”反馈给用户，而不是静默无感。（2026-06-02 已落地 duplicate result / toast）
- gallery 上传失败时保持当前图库原状，并提示用户重新选择文件。（2026-06-02 已落地）
- 删除未锁定 gallery item 时明确表达“从当前套组移除”，不暗示底层素材文件已删除。（2026-06-02 已落地）
- 删除 gallery item 时继续只删除当前 suite membership；如果 locked，说明被哪个动作组或 appearance slot 引用。（2026-06-02 已落地具体引用来源）
- orphan GC 或历史重复数据清理只作为显式维护入口，不在启动时自动执行；当前用户可见产品不提供自动清理入口。（2026-06-02 已固定边界）
- 如果未来重启重复 imported suite 清理，必须先提供预览、保留、忽略和可恢复策略。（已回填 issue 维护项）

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

- [x] 导入失败不会破坏用户当前 active suite。
- [x] 重复导入同内容包不会追加重复可见 suite / gallery membership，并有可理解反馈。
- [x] gallery 上传失败保持原 gallery membership，并给出轻量失败反馈。
- [x] 删除未锁定 gallery item 时反馈“从当前套组移除”。
- [x] 删除 locked gallery item 时，用户能理解为什么不能删，以及下一步应解除哪个引用。
- [x] 任何清理历史重复数据的入口都必须可预览、保守、可取消；当前没有用户可见自动清理入口。

建议验证：

```bash
npx vitest run src/console/suite-panel.test.ts src/console/gallery-panel.test.ts src/gallery/pet-gallery-usage.test.ts src/suite/pet-suite-package-import.test.ts src/suite/pet-suite-package-export.test.ts
npm run build
```

完成后回填：

- 已补充 `docs/product/桌宠套组产品说明.md` 中的重复导入、导入失败、图库上传失败、“从当前套组移除”和 locked 具体引用来源语义。
- 已更新 `docs/issue/2026-04-28-suite-scoped-gallery-storage-boundary.md`：suite gallery ownership、删除保护和重复导入入口已落地；历史重复 imported suite / imported asset group 仍作为独立维护项保留，不在本路线中自动清理。

## 波次 6：动作编辑的失败保持与恢复默认体验

状态：done（2026-06-02；素材替换失败保持、恢复默认作用域文案、动作模板不兼容提示和非法时长就地修正反馈均已覆盖）。

目标：

- 让动作编辑里的局部 authoring 操作更稳定：失败不改变当前动作，恢复默认语义清晰，输入非法可修正。

建议改动：

- 素材替换失败时保持当前动作组原素材，并给出轻量 toast。（已覆盖）
- 恢复默认应明确只恢复当前动作组的素材或设置，不误伤其他动作组。（2026-06-02 已细化 toast 文案）
- 动作模板不兼容时展示结构化原因，不把保存失败留成沉默状态。（已由 model summary reason 与 UI hint 覆盖）
- 时长输入非法时就地修正或阻止保存，并保持 runtime preview 不崩。（2026-06-02 已补修正反馈）

代码入口：

- `src/console/action-editor*.ts`
- `src/suite/pet-action-editor-model.ts`
- `src/runtime/pet-motion-contract.ts`
- `src/styles/action-editor.css`

验收：

- [x] 替换素材失败、恢复默认、非法时长和模板不兼容都有测试覆盖。
- [x] 失败后当前 action group snapshot 不被半更新。
- [x] runtime preview 与 action editor preview 对修正后的状态保持一致。

建议验证：

```bash
npx vitest run src/console/action-editor-panel.test.ts src/console/action-editor-card.test.ts src/console/action-editor-preview.test.ts src/suite/pet-action-editor-model.test.ts
npm run build
```

完成后回填：

- 已更新 `docs/product/桌宠素材编辑流程.md` 中的动作编辑可靠保存、恢复默认、模板不兼容和时长修正反馈语义。
- 若模板兼容 contract 变化，更新 `docs/architecture/runtime/pet-action-group-contract.done.md`。

## 风险与注意事项

- 诊断信息过少会继续无法排查，过多则可能泄露隐私；默认只保存脱敏摘要。
- provider 错误类别不应直接等同用户文案；内部 errorKind 可以细，用户文案可以简。
- suite / gallery 恢复不能把“文件内容相同”误判为“同一只桌宠作品”。
- 可恢复体验不等于每步都确认；优先做失败不破坏、操作可重试、危险操作可预览。
- 文档完成不代表 architecture 已变化；每个波次落地后再按事实回填长期文档。

## 收尾状态

本文档的波次 0-6 已完成。AI 失败诊断、最近失败入口、suite / gallery 保守恢复路径、locked 引用解释、历史清理边界和动作编辑恢复体验均已落地并通过验证；后续新增历史重复数据治理或维护入口时，应按独立 development / issue 任务重启。
