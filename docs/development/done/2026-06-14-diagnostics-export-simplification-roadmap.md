# Diagnostics Export Simplification Roadmap

> 类型：development task plan
> 创建日期：2026-06-14
> 状态：done（2026-06-14）
> 长期事实源：`docs/architecture/local-diagnostics.done.md`、`docs/design/control-console-ui-design.md`、`docs/design/ui-governance.md`
> 目标代码：`src/diagnostics/local-diagnostics-copy.ts`、`src/diagnostics/local-diagnostics.ts`、`src/console/app-rendering.ts`、`src/console/app.ts`、`src/console/ai-settings.ts`

## 背景

控制台当前已经把原 `advanced` 可见名降噪为 `诊断`，并且本机诊断底座已经升级为 renderer recent buffer + native diagnostics SQLite / fallback ring buffer + AI chat trace 的合并导出能力。

问题不在底层能力，而在用户可见形态仍残留多入口心智：

- 诊断页第一层有 `复制本机诊断`。
- AI 诊断区内还有聊天动作诊断、最近聊天失败诊断、连接诊断等独立复制按钮。
- AI 设置页中连接测试、模型刷新、最近失败等局部诊断也各自带有局部复制或局部详情。
- 用户需要判断“应该复制哪一类诊断”，这和常见桌面应用的一键导出日志 / 诊断报告心智不一致。

本路线目标是把诊断页从“多个排障按钮集合”收敛为“一个统一导出入口”。复杂度应进入导出物内部结构，而不是暴露给普通用户判断。

## 产品原则

诊断页负责生成一个可信、脱敏、Agent / 人都能快速读懂的诊断包；不负责让用户手动判断该导出哪一种日志。

界面原则：

- 主路径只有一个：`导出诊断`。
- `清除诊断记录` 保留为低频维护动作，视觉权重低于导出。
- 技术详情默认折叠，仅用于确认当前是否有 recent events、AI trace 或最近失败摘要。
- 不展示完整事件列表或常驻日志墙。
- 不把 provider id、HTTP status、endpoint path、credential source、本机路径或 raw payload 平铺到普通设置主层。

导出原则：

- 导出物内部结构化，方便 Agent 或维护者快速定位。
- 导出物必须低敏，沿用现有 redaction contract。
- native / diagnostics SQLite 不可用时应在导出物中标明 unavailable，而不是阻断导出。
- 当前第一阶段继续以剪贴板 JSON 为主；后续如需 `.json` / `.zip` 文件导出，再作为增量能力。

## 目标

- 诊断页第一层只保留统一 `导出诊断` 主操作。
- 统一导出 JSON 明确分组，不再像历史 blob 直接拼接。
- 把 AI chat trace、最近聊天失败、连接测试诊断、保存连接兼容摘要等纳入统一导出物的 section。
- 普通生产 UI 不再提供局部“复制某类诊断”按钮；如确需保留旧入口，只能放在明确的开发 / 测试门禁后。
- 更新测试，确保诊断页不会重新出现多个同级复制入口。

## 非目标

- 不做远程遥测、自动上传、云同步或支持工单系统。
- 不做完整日志浏览器、筛选器、图表、全文搜索或 SQL 查询 UI。
- 不扩大诊断可记录内容范围，不导出 API key、Authorization、token、provider raw payload、聊天正文、图片 bytes、完整本机路径或 SQL。
- 不改变 diagnostics SQLite retention 策略。
- 不把 AI 设置页改成 provider 调试台。
- 不要求第一波实现保存到文件或压缩包。

## 建议导出结构

第一版统一导出仍是 JSON，建议结构稳定为：

```json
{
  "kind": "z-pet-diagnostic-report",
  "schemaVersion": 1,
  "generatedAt": "2026-06-14T00:00:00.000Z",
  "surface": "console",
  "summary": {
    "rendererEventCount": 0,
    "nativeEventCount": 0,
    "aiChatTraceEventCount": 0,
    "recentAiFailureCount": 0,
    "diagnosticsDatabaseStatus": "ok"
  },
  "app": {
    "view": "console"
  },
  "diagnosticsDatabase": {
    "status": "ok"
  },
  "events": {
    "renderer": [],
    "native": []
  },
  "ai": {
    "chatTrace": {},
    "recentFailures": [],
    "connectionDiagnostics": null,
    "savedConfigurationDiagnostics": {
      "status": "ok",
      "items": []
    }
  },
  "notes": []
}
```

字段说明：

- `summary` 给 Agent 第一眼判断是否有 recent events、native 是否可用、AI trace 是否为空。
- `events.renderer` / `events.native` 保持最近 100 条上限。
- `ai.chatTrace` 保持最近 50 条上限，继续不包含聊天正文、provider payload 或 raw stream。
- `ai.recentFailures` 放聊天历史中的低敏 failure metadata。
- `diagnosticsDatabase` 不应使用空对象表达状态；可用时至少包含 `status: "ok"`，不可用时包含 `status: "unavailable"` 与可行动 `notes`。
- `ai.connectionDiagnostics` 只放最近一次连接测试的脱敏结果；没有就为 `null`，不可用时使用带 `status` 的对象。
- `ai.savedConfigurationDiagnostics` 放已保存连接的脱敏兼容摘要，但不展示 secret 或 raw endpoint。
- `notes` 用于提示“当前没有读到最近本机诊断事件”“native diagnostics unavailable”等可行动信息。

## Wave 0：路线入轨

状态：done（2026-06-14；本文档创建并进入 active development 列表）。

目标：

- 建立本文档，固定诊断页收敛方向。
- 把路线加入 `docs/development/README.md` Active 列表。
- 明确第一波不做文件导出，只做统一 JSON 与 UI 收敛。

验收：

- [x] 本文进入 Active development 列表。
- [x] 文档明确主路径只有统一导出入口。
- [x] 文档明确不做完整日志浏览器或远程遥测。

## Wave 1：统一报告结构

状态：done（2026-06-14；提交 `5520329 feat: structure console diagnostics report`）。

目标：

- 在 `src/diagnostics/local-diagnostics-copy.ts` 中新增或重命名统一报告生成入口，例如 `createConsoleDiagnosticReportCopy()`。
- 保留 `createConsoleLocalDiagnosticCopy()` 兼容入口，直到调用方迁移完成。
- 把当前 base diagnostic + AI chat trace 拼接结构整理为稳定 schema。
- 为最近 AI failure diagnostics、当前 AI connection diagnostic 与已保存连接兼容摘要建立可选 section，并定义空状态 / unavailable 状态表达。

建议代码位置：

- `src/diagnostics/local-diagnostics-copy.ts`
- `src/diagnostics/local-diagnostics.test.ts`
- `src/console/app-render-model.ts`
- `src/console/ai-settings.ts`
- `src/console/ai-chat-action-diagnostic.ts`

验收：

```bash
npx vitest run src/diagnostics/local-diagnostics.test.ts src/console/app.test.ts
```

测试应覆盖：

- 导出 `kind` / `schemaVersion` / `summary`。
- renderer / native / AI trace 计数正确。
- native 或 diagnostics SQLite unavailable 时报告仍能生成。
- 最近 AI failure diagnostics、当前 AI connection diagnostic 与已保存连接兼容摘要能进入统一报告；没有数据时使用明确空状态而不是 `{}`。
- 导出 JSON 不包含明显 secret-like value 或本机路径。

## Wave 2：诊断页 UI 收敛

状态：done（2026-06-14；提交 `0352957 feat: unify diagnostics export entry`）。

目标：

- 诊断页主按钮从 `复制本机诊断` 改为 `导出诊断`。
- 第一层只展示统一导出摘要、保留策略摘要和低权重 `清除诊断记录`。
- AI 诊断的连接、聊天动作、最近失败等信息进入折叠详情或统一状态 rows，不再各自暴露同级复制按钮。
- 页面文案从“复制脱敏排障摘要”收敛为“导出一份脱敏诊断报告”。

建议代码位置：

- `src/console/app-rendering.ts`
- `src/console/app.ts`
- `src/console/ai-settings.ts`
- `src/styles/console.css`
- `src/styles/console-ai-settings.css`

验收：

```bash
npx vitest run src/console/app.test.ts src/styles-console.test.ts
```

测试应覆盖：

- 诊断页存在 `data-local-diagnostic-copy` 或新的统一导出 data attribute，但可见文案为 `导出诊断`。
- 诊断页主层不再出现多个“复制 xx 诊断”同级按钮。
- `清除诊断记录` 仍可用，并继续清除 renderer diagnostics、AI chat trace 和 native diagnostics。
- AI 设置页连接测试仍给普通摘要，技术详情默认折叠。

## Wave 3：局部诊断入口归并

状态：done（2026-06-14；提交 `0352957 feat: unify diagnostics export entry`）。

目标：

- 审计 AI 设置、模型管理、连接测试、聊天失败摘要中的局部诊断复制入口。
- 保留必要的“详情”展示，但普通生产 UI 的复制动作统一指向诊断页导出；旧的局部复制入口只允许在明确开发 / 测试门禁后保留。
- 确认用户不需要在普通设置路径判断复制哪类诊断。

建议代码位置：

- `src/console/ai-settings.ts`
- `src/console/ai-settings-panel.ts`
- `src/console/ai-settings-panel.test.ts`
- `src/console/app.test.ts`

验收：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/console/app.test.ts
```

测试应覆盖：

- AI 设置页普通主层没有独立“复制聊天动作诊断”“复制最近失败诊断”等按钮。
- 折叠详情内也不会在普通生产 UI 暴露局部复制按钮；如存在开发 / 测试门禁，测试需覆盖默认关闭。
- 连接测试失败仍能指出可修正字段：API Key、API 地址、默认模型或兼容模式。
- 统一导出报告仍包含必要 AI 排障 section。

## Wave 4：长期文档回填与完成归档

状态：done（2026-06-14；长期文档已回填，本文已移入 `docs/development/done/`）。

目标：

- 将稳定后的诊断页形态回填到 `docs/design/control-console-ui-design.md`。
- 如统一报告 schema 成为长期 contract，回填 `docs/architecture/local-diagnostics.done.md`。
- 若实现仍只停留在剪贴板 JSON，文档中明确文件导出 / zip 是后续候选，不把它写成已落地能力。
- 完成后将本文移入 `docs/development/done/` 并更新 development README。

验收：

```bash
npx vitest run src/diagnostics/local-diagnostics.test.ts src/console/app.test.ts src/console/ai-settings-panel.test.ts
npm run build
```

## 完成条件

- 诊断页第一眼只看到一个统一导出入口和一个低权重清除入口。
- 统一导出 JSON 有稳定 `kind`、`schemaVersion`、`summary` 和清晰 section。
- 导出物包含 renderer、native、diagnostics database retention、AI chat trace 和最近 AI failure / connection diagnostics 的低敏摘要。
- 不再要求用户判断应复制哪一种诊断。
- 长期设计 / 架构文档已同步最新事实。

## 完成记录

- 新增 `createConsoleDiagnosticReportCopy()`，统一导出 `kind: "z-pet-diagnostic-report"`、`schemaVersion: 1`、`summary`、`events`、`ai`、`diagnosticsDatabase` 和 `notes`。
- 保留 `createConsoleLocalDiagnosticCopy()` 作为兼容包装，调用方已迁移到统一导出入口。
- 诊断页主按钮改为 `导出诊断`，清除动作改为 `清除诊断记录`。
- AI 连接、聊天动作和最近失败诊断保留摘要 / 折叠详情，但生产 UI 不再暴露局部复制按钮。
- 统一报告纳入 AI chat trace、最近 AI failure、最近连接测试诊断和已保存连接兼容摘要；API 根地址脱敏为 origin + path，不导出 query、hash 或 secret。
- 长期事实已同步到 `docs/architecture/local-diagnostics.done.md` 与 `docs/design/control-console-ui-design.md`。

## 验证记录

2026-06-14 已通过：

```bash
npx vitest run src/diagnostics/local-diagnostics.test.ts
npx vitest run src/diagnostics/local-diagnostics.test.ts src/console/app.test.ts src/console/ai-settings-panel.test.ts
npx vitest run src/styles-console.test.ts
npx vitest run src/diagnostics/local-diagnostics.test.ts src/console/app.test.ts src/console/ai-settings-panel.test.ts src/styles-console.test.ts
npm run build
```
