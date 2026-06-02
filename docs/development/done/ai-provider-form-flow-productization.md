# AI Provider Form Flow Productization Roadmap

> 类型：development task plan
> 创建日期：2026-05-28
> 状态：done
> 参考调研：`docs/navigation/2026-05-28-ai-provider-form-flow-research.md`
> 前置任务：`docs/development/done/ai-provider-settings-ui-productization.md`
> 关联长期文档：`docs/architecture/ai/ai-provider-configuration.done.md`、`docs/architecture/ai/ai-provider-integration.done.md`、`docs/architecture/ai/ai-credential-boundary.done.md`、`docs/design/control-console-ui-design.md`、`docs/product/AI桌宠聊天产品说明.md`

## 背景

2026-05-27 的 AI Provider Settings UI Productization 已经完成第一轮信息降噪：AI 设置页主对象从内部 route 字段收口为“AI 服务商连接”，`providerId`、`apiFormat`、endpoint path、模型级协议覆盖和诊断字段已经进入高级 / 诊断层。

2026-05-28 的表单流调研进一步确认，当前剩余问题不在 AI Gateway 架构，而在首配路径：

- 用户不知道应该先选服务商、先填 Key、先选模型，还是先测试连接。
- 内建服务商的 API 地址仍然容易让用户误以为必须理解 endpoint。
- 推荐模型、远端模型、手动模型和默认模型的关系还不够自然。
- 测试失败后，用户需要明确知道应该回到 API Key、API 地址还是默认模型字段修正。

因此本路线继续保持底层配置模型不变，把开发范围限定在控制台 AI 设置表单的填写节奏、字段显隐、模型选择触发和测试反馈归因。

## 目标

- 把新建连接改成更短的首配流：`选择服务商 -> 填 Key / API 地址 -> 选择默认模型 -> 测试并保存`。
- 内建服务商主路径隐藏可编辑 API 地址，只显示默认地址摘要或高级入口。
- 自定义 OpenAI 兼容服务和 OpenCode Go 保留 API 地址主字段。
- 默认模型表现为一个选择器，候选来源合并推荐模型、远端发现模型、已启用模型和手动模型。
- 在打开默认模型选择器或用户主动刷新时自然触发远端模型发现。
- 测试连接按钮在禁用态说明缺少什么；失败后把错误回写到对应字段区域。
- 保留“仅保存 / 稍后测试”的逃生路径，但让“测试并保存”成为推荐完成动作。
- 继续保持编辑连接和管理模型的职责分离。

## 非目标

- 不重写 AI Gateway、AI model route resolver、credential store、Tauri native provider request 或 settings store 数据结构。
- 不改变一条 connection 管多个模型的配置模型。
- 不让桌宠套组携带 provider settings、credential ref 或 API Key。
- 不把 `apiFormat`、endpoint path、provider id 从高级 / 诊断层移回普通主层。
- 不引入 provider marketplace、价格、额度、团队网关、代理规则或多账号轮询。
- 不要求第一阶段实现 provider 能力探测和模型能力自动回写；如连接测试识别能力，只回写产品层标签。

## 设计原则

### 首屏先确定连接对象

新建连接时先展示服务商选择，而不是立即进入所有字段混排。

服务商卡片 / 紧凑列表主层展示：

- 服务商名称：OpenAI、Anthropic、Google Gemini、OpenRouter、自定义 OpenAI 兼容服务、OpenCode Go。
- 一句用途说明。
- 推荐模型摘要。
- `获取 API Key` 或 `查看服务文档` 外链。

主层不展示：

- `providerId`
- `apiFormat`
- endpoint path
- SDK fallback
- credential source

### API 地址是例外处理

内建服务商默认走内置 API 地址。主表单只需要表达“使用默认 API 地址”，并允许用户通过高级入口查看或恢复默认地址。

以下情况才在主路径展示 API 地址输入：

- 自定义 OpenAI 兼容服务。
- OpenCode Go。
- 已有连接使用了自定义 base URL。
- Anthropic 这类 catalog 标记为允许自定义 endpoint，且用户主动展开“自定义地址”。

用户粘贴完整 `/chat/completions`、`/responses`、`/messages` 或 `/models` endpoint 时，继续沿用现有规整逻辑保存为 API 地址。

### 模型选择跟随连接草稿

默认模型 select 的候选来源按优先级合并：

1. 当前草稿已启用模型。
2. 远端发现模型。
3. 服务商推荐模型。
4. 手动添加模型。

打开默认模型 select 时，如果草稿满足远端发现条件且当前会话还没有发现过，应自动触发一次模型发现。发现失败不阻断保存，回退到推荐模型和手动模型入口。

### 测试反馈回到字段

连接测试结果除了更新连接卡片诊断，也要在表单内落到可修正位置：

- `missing-credential`：API Key 行下方。
- `invalid-credential`：API Key 行下方，并提示重新生成或检查服务商账号。
- `model-unavailable`：默认模型行下方，并提供切换推荐模型、刷新模型或手动输入。
- `provider-unavailable` / `request-timeout`：API 地址行下方；内建服务商提示稍后重试或恢复默认地址。
- 兼容模式错误：高级兼容设置摘要中提示。

测试按钮禁用时必须解释当前缺少 Key、API 地址或默认模型。

## 推荐信息架构

### 新建连接

#### Step 1：选择服务商

主操作：

- 选择服务商卡片后进入 Step 2。

卡片内容：

- 服务商显示名。
- 简短说明。
- 推荐模型标签。
- API Key 获取 / 文档外链。

推荐默认排序：

1. OpenAI
2. Anthropic
3. Google Gemini
4. OpenRouter
5. 自定义 OpenAI 兼容服务
6. OpenCode Go

#### Step 2：连接并选择模型

字段顺序：

1. `连接名称`
   - 默认使用服务商名。
   - 允许用户改成“工作用 OpenAI”这类本机名称。
2. `API Key`
   - 主路径字段。
   - 文案继续强调只保存在本机凭据存储。
3. `API 地址`
   - 自定义服务默认显示。
   - 内建服务商默认隐藏可编辑输入，只显示默认地址摘要或高级入口。
4. `默认模型`
   - select / combobox。
   - 候选来源合并推荐、远端、已启用、手动。
   - select 打开时可触发远端发现。
5. `高级兼容设置`
   - 默认折叠。
   - 保留兼容模式、实际请求路径摘要和诊断字段。

底部动作：

- 主动作：`测试并保存`
- 次动作：`仅保存`
- 次动作：`返回选择服务商`
- 取消：关闭表单，不保存草稿。

### 编辑连接

编辑连接直接进入 Step 2，不要求重新选择服务商。

主层只编辑连接级信息：

- 连接名称
- API Key
- API 地址
- 默认模型
- 高级兼容设置

如果用户需要换服务商，第一阶段建议通过新建连接完成，避免把已有 credential ref 和模型列表迁移成高风险交互。

### 管理模型

管理模型保持独立表面：

- 推荐模型
- 远端模型
- 手动模型
- 启用 / 停用
- 设为默认
- 模型级兼容模式高级展开

新建 / 编辑连接表单只需要提供默认模型选择和轻量手动添加入口，不把完整模型管理塞回首配路径。

## 波次计划

### Wave 0：规划入轨与代码现状确认

状态：done。

目标：

- 固定本轮只改表单填写节奏，不改 AI Gateway 和 settings store。
- 确认现有代码入口、测试入口和上一轮 productization 已完成事实。
- 把本路线加入 `docs/development/README.md` Active 列表。

代码入口：

- `src/console/ai-settings.ts`
- `src/console/ai-settings-panel.ts`
- `src/console/ai-settings-state.ts`
- `src/styles/console.css`
- `src/ai/ai-service-preset-catalog.ts`
- `src/ai/ai-model-discovery.ts`
- `src/ai/ai-connection-diagnostic.ts`

验收：

- 本文档进入 development 目录。
- 后续实现可从 Wave 1 直接开工。

### Wave 1：新建连接两段式骨架

状态：done。

目标：

- 新建连接从单页表单改成两段式：先选服务商，再填连接信息。
- 编辑连接和管理模型继续沿用现有入口，不受新建 Step 1 影响。

建议改动：

- `src/console/ai-settings-state.ts`
  - 增加表单阶段状态，例如 `provider-selection` / `connection-form`，或在现有 `create` mode 下派生阶段。
  - 保持 `edit` 和 `add-model` 行为稳定。
- `src/console/ai-settings.ts`
  - 拆出 `renderAiServicePresetChooser`。
  - 新建模式优先渲染服务商选择。
  - 服务商卡片读取 `listAiServicePresets()`，展示 displayName、recommendedModelIds、helpURL。
- `src/console/ai-settings-panel.ts`
  - 为服务商卡片增加选择事件。
  - 选择后按 preset 填充 providerId、servicePresetId、defaultModelId、defaultApiFormat、defaultBaseURL。
  - 返回选择服务商时保留用户已填草稿或按产品决定重置。
- `src/styles/console.css`
  - 增加紧凑 service preset grid/list 样式，保持控制台现有克制风格。

验收：

- 点击“新增连接”先看到服务商选择，而不是直接看到 Key、API 地址、兼容模式和模型管理。
- 选择 OpenAI / Anthropic / Gemini / OpenRouter 后进入连接表单，并自动填入连接名称和推荐默认模型。
- 选择自定义 OpenAI 兼容服务后进入连接表单，并显示 API 地址字段。
- 编辑已有连接仍直接进入连接表单。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/console/app-render-model.test.ts
npm run build
```

完成记录（2026-05-28）：

- 已新增 `provider-selection` / `connection-form` 表单阶段，新建连接先进入服务商选择页；编辑连接和管理模型仍直接进入原连接表单 / 模型管理表面。
- 服务商选择页已读取 `listAiServicePresets()` 渲染 OpenAI、Anthropic、Google Gemini、OpenRouter、自定义 OpenAI 兼容服务和 OpenCode Go，并在选择后填充连接名称、provider、service preset、默认模型、兼容模式、默认 API 地址和推荐模型 metadata。
- 已补充两段式入口、指定 preset 首配、状态透传和 helper 行为测试。
- 已验证：`npx vitest run src/console/ai-settings-state.test.ts src/console/app-render-model.test.ts src/console/ai-settings-panel.test.ts`、`npm run build`。

### Wave 2：连接表单字段显隐与默认地址摘要

状态：done。

目标：

- 内建服务商主路径隐藏可编辑 API 地址。
- 自定义服务、OpenCode Go、已有自定义地址继续显示 API 地址输入。
- 高级兼容设置保留默认地址、兼容模式和 endpoint 诊断摘要。

建议改动：

- `src/console/ai-settings.ts`
  - 调整 `shouldRenderApiAddressField` 判定，不只看 provider 是否 requires base URL，而是结合 service preset、已有 baseURL 和用户是否展开自定义地址。
  - 内建服务商显示“使用默认 API 地址”的摘要。
  - 自定义服务显示 API 地址输入，并提供 datalist / placeholder。
  - 高级兼容设置中保留默认 API 地址和实际请求路径摘要。
- `src/console/ai-settings-panel.ts`
  - 保存时继续走现有 `normalizeAiServiceBaseURL` 和 settings store 校验。
  - 如果用户恢复默认地址，确保提交时不保存多余 baseURL。

验收：

- OpenAI、Gemini、OpenRouter 首配时不需要理解 API 地址。
- 自定义 OpenAI 兼容服务首配时必须能看到 API 地址。
- OpenCode Go 显示默认 API 地址或可编辑地址，不破坏现有 preset 行为。
- 粘贴完整 endpoint 仍会规整成 API 地址。

建议验证：

```bash
npx vitest run src/ai/ai-settings-store.test.ts src/console/ai-settings-panel.test.ts
npm run build
```

完成记录（2026-05-28）：

- 已把连接表单的 API 地址输入从底层 `requiresBaseUrl` 判定调整为服务预设主路径判定：自定义 OpenAI 兼容服务、OpenCode Go 和已有自定义地址继续展示输入；OpenAI、Anthropic、Gemini、OpenRouter 使用默认地址时不在主路径展示可编辑输入。
- 高级兼容设置已补充默认 API 地址摘要；无显式 URL 的内建服务商展示“内建默认 API 地址”，有默认根地址的服务商展示脱敏后的默认根地址。
- 自定义 Anthropic-compatible 地址编辑时仍保留 API 地址输入，清空后可回到 Anthropic 默认地址；粘贴完整 endpoint 的规整逻辑继续交由现有 store / runner 处理。
- 已补充表单测试覆盖默认地址隐藏、OpenCode Go 主路径地址输入和自定义 Anthropic 地址恢复默认。

### Wave 3：默认模型选择器与自然发现

状态：done。

目标：

- 新建 / 编辑连接主路径只露出一个默认模型选择器。
- 候选来源合并推荐、远端、已启用和手动模型。
- 打开默认模型选择器时自动尝试远端发现。

建议改动：

- `src/console/ai-settings.ts`
  - 新增默认模型 select / combobox 渲染，候选项分组展示来源。
  - 推荐模型和远端模型继续使用 metadata 标记来源。
  - 保留轻量“手动输入模型 ID”入口。
- `src/console/ai-settings-panel.ts`
  - 在 select focus / pointerdown / open 等可控事件上触发一次模型发现。
  - 用草稿里的 providerId、servicePresetId、baseURL、apiFormat、credentialRef 构造发现请求。
  - 发现成功后合并模型，不覆盖用户手动模型和已启用模型。
  - 发现失败只更新 discovery diagnostic，不阻断保存。
- `src/console/ai-settings-state.ts`
  - 如需要，增加“本草稿是否已自动发现过”的临时状态，避免反复请求。

验收：

- OpenAI / OpenRouter 在 Key 可用时，打开默认模型选择可以自动发现远端模型。
- Anthropic / Gemini 在当前 catalog 仍不支持自动发现时，显示推荐模型和手动入口。
- 远端发现失败后仍能选择推荐模型或手动模型。
- 管理模型弹窗仍能完整管理模型列表。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-model-discovery.test.ts
npm run build
```

完成记录（2026-05-28）：

- 已把新建 / 编辑连接主路径从完整模型列表管理收口为一个“默认模型”选择器；完整推荐、远端、手动、模型级兼容设置仍保留在独立“管理模型”表面。
- 默认模型选择器按“当前连接模型、远端发现、推荐模型、手动模型”合并候选；选择远端或手动模型时会写入连接模型 metadata，不覆盖已有手动模型。
- 打开默认模型选择器时会对支持的服务自动触发一次远端模型发现；手动“刷新模型”仍可重复触发，Anthropic / Gemini 等暂不支持发现的服务回退到推荐模型和手动输入。
- 已补充主表单远端发现、无发现服务回退、手动默认模型输入和既有模型管理发现路径测试。

### Wave 4：测试并保存与字段级反馈

状态：done。

目标：

- 让“测试并保存”成为推荐完成动作。
- 测试按钮禁用态说明缺少 Key、API 地址或默认模型。
- 测试失败信息回写到对应字段上下文。

建议改动：

- `src/console/ai-settings-state.ts`
  - 增加表单级 validation / field feedback 状态，或从 `AiConnectionDiagnostic` 派生字段提示。
- `src/console/ai-settings.ts`
  - 渲染 API Key、API 地址、默认模型行下方的字段级提示。
  - 渲染测试按钮禁用原因。
  - 底部主动作改为 `测试并保存`，次动作保留 `仅保存`。
- `src/console/ai-settings-panel.ts`
  - `测试并保存` 流程先保存 credential / draft，再发起连接测试；测试成功后关闭表单并更新连接卡片。
  - 测试失败时保持表单打开，并把诊断映射到字段提示。
  - `仅保存` 继续允许用户暂时跳过测试，但连接卡片应保留未测试 / 最近失败状态。

诊断到字段映射：

| error kind | 字段位置 | 建议文案方向 |
| --- | --- | --- |
| `missing-credential` | API Key | 需要填写 API Key 后才能测试 |
| `invalid-credential` | API Key | Key 被服务商拒绝，请检查账号或重新生成 |
| `model-unavailable` | 默认模型 | 当前模型不可用，请切换推荐模型或刷新模型 |
| `provider-unavailable` | API 地址 | 服务暂不可用；自定义地址请检查 API 地址 |
| `request-timeout` | API 地址 | 请求超时，请稍后重试或检查网络 / 地址 |
| `rate-limited` | 表单摘要 | 服务商限流，稍后重试 |
| `unsupported-capability` | 高级兼容设置 | 当前兼容模式不支持该请求 |

验收：

- 缺 Key 时测试按钮不可用，并说明缺少 API Key。
- 缺 API 地址的自定义服务测试按钮不可用，并说明缺少 API 地址。
- 缺默认模型时测试按钮不可用，并说明需要选择模型。
- Key 错误、模型错误、地址错误时，用户能看到应该修改哪个字段。
- 测试成功后表单关闭，连接卡片显示最近测试成功。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-connection-diagnostic.test.ts
npm run build
```

完成记录（2026-05-28）：

- 连接表单底部已改为推荐主动作“测试并保存”，并保留“仅保存”作为跳过测试的逃生路径；“仅保存”继续不调用连接测试。
- 测试并保存会先落本机连接配置和 API Key，再用保存后的 credential ref / provider / model / baseURL 发起连接测试；测试成功关闭表单并更新连接卡片，测试失败保留表单打开。
- 测试按钮禁用态已按缺少 API Key、缺少自定义 API 地址、缺少默认模型显示原因，并把提示落回对应字段。
- 连接测试失败已按 `missing-credential` / `invalid-credential` / `model-unavailable` / `provider-unavailable` / `request-timeout` / `rate-limited` / `unsupported-capability` 映射到 API Key、默认模型、API 地址、表单摘要或高级兼容设置。
- 已补充测试覆盖禁用原因、仅保存不测试、测试成功关闭表单和测试失败字段归因。

### Wave 5：编辑 / 管理模型收口与视觉 QA

状态：done。

目标：

- 确认新建、编辑、管理模型三个表面职责清楚。
- 做控制台桌面窗口和窄窗口视觉 QA。
- 把稳定结论回填长期文档。

建议动作：

- 检查新建连接：
  - 服务商选择页。
  - 内建服务商连接表单。
  - 自定义服务连接表单。
  - 错误反馈。
- 检查编辑连接：
  - 直接进入连接级字段。
  - 不强迫重新选择服务商。
  - 高级兼容设置仍可用。
- 检查管理模型：
  - 推荐、远端、手动、默认模型路径完整。
  - 模型级兼容模式仍在高级展开中。
- 使用 Browser 插件打开 `http://localhost:1420/?view=console&section=ai` 做截图和交互验证。

验收：

- 表单、按钮、chip、长模型 ID 在控制台常见窗口宽度下不溢出。
- 没有 UI 文案重新暴露 `providerId`、`apiFormat` 或 endpoint path 到普通主层。
- 新建 OpenAI / Anthropic / Gemini 这类内建服务商时，主路径接近“只填 Key、确认模型、测试并保存”。
- 新建自定义 OpenAI-compatible 时，主路径是“填 API 地址、Key、模型、测试并保存”。
- 错误路径能归因到 Key、模型或地址。

建议验证：

```bash
npm run dev
npx vitest run src/console/ai-settings-panel.test.ts src/console/app-render-model.test.ts src/styles.test.ts
npm run build
```

完成后回填：

- `docs/design/control-console-ui-design.md`：补充 AI 连接两段式首配流、字段级错误和默认模型选择器规则。
- `docs/product/AI桌宠聊天产品说明.md`：同步用户如何完成 AI 服务商连接。
- `docs/architecture/ai/ai-provider-configuration.done.md`：若实现改变配置体验描述，回填用户配置体验段落；若仅为 UI 节奏变化，可只补相关引用。
- 本文档状态从 active 改为 done，并补充视觉 QA 记录。

完成记录（2026-05-29）：

- 已用 Browser 插件打开 `http://localhost:1420/?view=console&section=ai` 复核服务商选择页、内建 OpenAI 连接表单、自定义 OpenAI-compatible 连接表单和管理模型弹窗。
- 桌面宽度下，新建连接先进入服务商选择；OpenAI 主路径没有可编辑 API 地址；自定义 OpenAI-compatible 主路径显示 API 地址；缺 API Key 时禁用“测试并保存”，并在 API Key 字段和底部显示原因。
- 窄窗口 `640x760` 下，服务商卡片切为单列；连接表单、底部按钮、模型 chip、默认模型选择器和管理模型列表没有横向溢出。
- 编辑 / 管理模型职责已收口：编辑连接直接进入连接级字段；新建 / 编辑主路径使用默认模型选择器；完整推荐模型、远端模型、手动模型、启用 / 默认和模型级兼容模式保留在“管理模型”表面。
- 已回填 `docs/design/control-console-ui-design.md`、`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-provider-configuration.done.md`，并把本文档移入 `docs/development/README.md` Done 列表。
- 已验证：`npx vitest run src/console/ai-settings-panel.test.ts src/console/app-render-model.test.ts src/styles.test.ts`、`npm run build`。

## 手工验收路径

### 内建服务商

以 OpenAI / Anthropic / Gemini 为代表：

1. 新增连接。
2. 选择服务商。
3. 表单自动生成连接名称和推荐默认模型。
4. 主路径不出现可编辑 API 地址。
5. 填 API Key。
6. 看到推荐模型，或在支持发现的服务上打开模型选择触发发现。
7. 测试并保存。

通过标准：

- 用户不需要理解 endpoint、request path 或 `apiFormat`。
- 测试失败时能回到 API Key 或模型字段修正。

### OpenRouter / 自定义 OpenAI-compatible

1. 新增连接。
2. 选择 OpenRouter 或自定义 OpenAI 兼容服务。
3. 自定义服务填写 API 地址；OpenRouter 使用默认地址。
4. 填 API Key。
5. 打开默认模型选择，能发现远端模型或回退到推荐 / 手动模型。
6. 测试并保存。

通过标准：

- 自定义服务缺 API 地址时不能测试，并说明原因。
- 远端发现失败不阻断保存和手动模型。

### 错误路径

覆盖以下场景：

- 缺 API Key。
- API Key 错误。
- 默认模型不可用。
- 自定义 API 地址错误。
- 请求超时。

通过标准：

- 每类失败都能显示普通摘要。
- 字段级提示能指出用户下一步该改 Key、模型还是 API 地址。
- 诊断详情继续脱敏，不展示明文 key、Authorization header 或 provider 原始响应。

## 测试关注点

- 旧连接读取、迁移、分组和激活行为不变。
- 连接级 credential ref 不变。
- API Key 不进入普通 settings store、聊天历史、套组导出或日志。
- 模型级 `apiFormat` 覆盖仍可保存和读取。
- `normalizeAiServiceBaseURL` 仍能规整完整 endpoint。
- OpenCode Go 默认 base URL、默认兼容模式和推荐模型不退化。
- 远端发现失败不删除已保存模型、手动模型或默认模型。
- “仅保存”不要求连接测试成功。
- 连接测试仍使用当前 provider/model/baseURL/credentialRef 发起最小请求。

## 代码入口

- `src/console/ai-settings.ts`：AI 设置页 markup、服务商选择、新建 / 编辑表单、模型管理、诊断展示。
- `src/console/ai-settings-panel.ts`：AI 设置页交互、草稿更新、服务商选择、模型发现、保存和测试动作。
- `src/console/ai-settings-state.ts`：表单模式、草稿和临时 UI 状态。
- `src/styles/console.css`：控制台 AI 设置样式。
- `src/ai/ai-service-preset-catalog.ts`：用户可见服务商模板、默认地址、推荐模型、help URL。
- `src/ai/ai-provider-catalog.ts`：底层 provider 元数据。
- `src/ai/ai-model-discovery.ts`：远端模型发现契约。
- `src/ai/ai-tauri-model-discovery-runner.ts`：连接级远端模型发现 runner。
- `src/ai/ai-connection-diagnostic.ts`：连接测试诊断契约和脱敏展示。
- `src/ai/ai-settings-store.ts`：AI 连接与模型配置持久化。

## Summary

本路线把上一轮“summary-first 连接表面”继续推进成“首配流”：用户先选择服务商，再只处理这条连接真正需要填写的 Key、地址和默认模型。高级兼容能力继续存在，但不抢占首次配置路径；连接测试不只是一个诊断按钮，而是表单完成判断和字段级修正入口。
