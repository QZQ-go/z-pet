# 聊天操作记录空折叠项调查

- 日期：2026-10-19
- 调查基线：`95466669`，当前工作区；本文涉及的 renderer、类型桥、应用工具审计和 Skill 实现没有未提交差异。其他进行中的 Pi 改动不属于本次范围。
- 状态：本文保留实施前调查证据；维护者确认后已按 [ZP-2026-0132](../../tasks/done/ZP-2026-0132-operation-record-disclosure.md) 完成实现与验收，现行规则见聊天设计和助理工作区架构。
- 输入：维护者提供的聊天工作过程截图；其中 Skill 列表、成功和失败的 Skill 说明读取展开无正文，参考资料读取只显示相对路径。

## 结论

问题可以由当前渲染器复现，包含三层原因：子操作无条件输出可展开容器；应用工具的执行记录缺少目标与结果摘要；失败解释只覆盖部分工具。不是 Skill 必然没有返回内容，也不是专属于历史重开的显示问题。

建议采用「有可读的增量信息才可展开」，同时补齐操作对象、结果摘要和失败说明。成功且没有额外信息的记录保持普通状态行；不为保留箭头填充「暂无详情」或重复「完成」。详情可以是目标、来源、读取范围、截断状态、失败原因或成果入口，不要求复制完整工具正文。

## 调查基线实现证据

1. [聊天 renderer](../../../src/chat/pet-chat-assistant-controller.ts) 的 `operationsHtml`（352–363 行）对所有操作生成 `<details><summary>…`。除搜索和命令外，目标与详情仅取 `operation.path`；空路径仍生成一个空段落。`skillId`、`referencePath` 和 `bytes` 不参与显示。样式 [chat-assistant.css](../../../src/styles/chat-assistant.css) 同时赋予箭头、pointer 和 hover，因此用户收到的点击提示与实际内容不匹配。
2. [失败说明映射](../../../src/assistant/assistant-client.ts) 的 `assistantOperationFailureMessage`（132–144 行）只解释三个 bash 错误和 web_search；Skill 等应用工具返回 `undefined`。其 `code` 已存在于记录，但界面只显示「失败」。截图不能证明具体是哪一种失败码。
3. [原生应用工具审计](../../../src-tauri/src/commands/assistant/app_tools.rs) 的 `record_app_result`（1394–1445 行）只有 reference 工具保留经校验的 Skill ID 和相对路径。`skills_load` 不保留名称或 ID，`skills_list` 不保留数量；多数成功应用工具因此没有当前 renderer 可以显示的详情。套组、能力查询、AI 连接和生成任务等也使用这一入口，存在同类缺口。
4. [Skill 工具实现](../../../src-tauri/src/commands/skills.rs) 的 `project_skill_list` 和 `project_skill_load` 返回名称、来源、描述等信息；load 还返回正文和截断状态。reference 返回内容、总行数、续读位置和哈希。工具结果与 UI 操作记录是不同的数据投影：不能根据空展开区推断模型没有读到内容。
5. [原生任务存储](../../../src-tauri/src/commands/assistant/mod.rs) 的持久化、加载和 snapshot 复用同一 Operation 结构；[前端 IPC](../../../src/assistant/assistant-client.ts) 直接接收 snapshot。摘要缺失主要发生在建立 Operation 时，不是重开记录时才丢失。旧记录没有的数据不能靠渲染恢复。
6. `taskHtml`（383–395 行）的父级工作过程也无条件可展开，审批和 host 确认卡在其正文外。曾出现审批、但尚无操作的任务可能出现空父级详情；普通无工具聊天已被过滤，不能将此扩大为所有空操作聊天。此边界来自代码检查，未做原生界面复现。
7. [空间最近工作](../../../src/assistant/assistant-space-app.ts) 的 `operationHtml`（75–81 行）也只使用路径及同一失败解释函数。它不是相同的子项折叠结构，但同样缺少 Skill 对象和失败说明；后续应共用展示摘要，避免聊天与空间表达不同。

## 验证与覆盖边界

用 esbuild 在内存中打包当前 `createPetChatAssistantController`，通过 jsdom 和合成 snapshot 挂载真实 renderer，先刷新 running 再刷新 completed。未写入应用状态，未调用模型，未读取用户聊天正文。结果如下：

| 合成操作 | 当前可展开 | 实际详情文本 |
| --- | --- | --- |
| skills_list 成功，空 path | 是 | 空 |
| skills_load 成功，提供 skillId 和 bytes、空 path | 是 | 空 |
| skills_load 失败，code=skill-not-found、空 path | 是 | 空 |
| skills_read_reference 成功 | 是 | references/example.md |
| app_list_capabilities 成功，空 path | 是 | 空 |
| read 成功 | 是 | /example/notes.md |

这些 ID、路径、字节数与失败码均为合成验证输入，不是截图那次操作的实际数据。特意为 load 提供 skillId 和 bytes，验证即使数据存在，当前 renderer 仍不会使用；真实 native 的 load 记录目前还缺这些字段。

现有 `pet-chat-assistant-controller.test.ts` 专项 47/47 通过，说明当前测试未防住该问题。它覆盖有路径步骤、命令输出、状态和焦点；没有 skills_* 空路径用例，也没有「详情正文必须有可读内容」断言。名为失败步骤的测试主要验证失败状态，没有验证原因可检查。

调查阶段未修改产品代码、未运行全量构建或 Rust 测试、未启动原生聊天重放；本报告结论基于源码、用户截图、内存 DOM 复现和当时的前端专项。后续实现与验证回执见上述任务，不将后续结果混同于调查基线。

## 建议的交互规则

| 状态 | 建议 |
| --- | --- |
| 成功且没有额外信息 | 显示动作、可用目标和状态的普通行，无箭头、无可点击暗示、不进入 Tab 顺序。 |
| 有可读详情 | 使用原生 details/summary；展开后必须提供摘要之外的信息。先生成经过 trim、过滤和脱敏的详情模型，再判断能否展开。 |
| 正在执行、暂无详情 | 行内显示执行中；真实详情到达后才提供展开入口，不制造空等待区。 |
| 失败 | 行内给出可信的短原因；有补充信息再展开。已知错误码映射到可读说明，未知码给出诚实兜底，必要时仅在详情显示有界的安全代码。不能猜测具体原因。 |
| 旧记录缺字段 | 只展示当时保存的事实；无增量详情则普通行。不要从当前 Skill 文件补造当时的读取结果。 |
| 父级工作过程无操作正文 | 同样判断是否有可展示正文；审批和确认控件继续处于主层。停止说明等真实内容仍可形成详情。 |

父级包含操作列表时仍然有展开价值，即使列表中的若干子操作只是普通行。操作总数和失败次数继续反映真实记录，不能因为去掉空折叠项而删除执行事实。

应保持[现有聊天设计](../../design/chat-window-ui-design.md#工作过程时间线)的手动展开优先、低噪音、顺序时间线和轮询保焦。普通行与可展开行切换时不抢焦点；若正在聚焦的 summary 被移除，焦点应回到稳定工作区域。当前 `replaceSlotElement` 只兜底到父 summary，父级也变普通行时需要相应调整。

## 建议实施范围

### 第一层：修正展示契约

- 提取供聊天和空间使用的操作展示模型，分清标题目标、状态摘要和可选详情。
- 子操作、父级工作过程都按实际内容决定 disclosure；不渲染空段落。
- 补齐 Skill 与常见应用工具错误说明，停止和取消不当作普通失败。
- 用现有 reference 的 skillId、相对路径、bytes 提供明确对象和读取量；指纹与哈希不占普通主层。

### 第二层：补可追溯的有限摘要

- skills_list：记录实际返回数量、外部源状态；若未来增加名称列表，限制长度并明确是否截断，不能把返回数量冒充注册表总数。
- skills_load：成功和失败都保留已校验的调用对象；成功时增加名称、来源、实际读取量和截断状态。
- skills_read_reference：利用已有审计字段，按需补读取行范围和截断状态。
- 其他应用工具按对象补白名单摘要，例如套组名称、查询数量或安装结果；不把任意结果 JSON 透传给 UI。字段可选，以兼容旧状态文件。

具体标签示例为「读取 Skill 说明 · 某 Skill · 完成」，详情可包含来源、读取量与是否截断；如果失败码确为 skill-not-found，可显示「读取 Skill 说明 · 某 Skill · 未找到该 Skill」。这些是建议文案，不是对截图失败原因的判断。

不把 Skill 全文或任意工具结果复制进普通操作记录。当前[架构边界](../../architecture/ai/companion-assistant-workspace.done.md#agent-skill-注册表zp-2026-0081)和 [reference 审计测试](../../../src-tauri/src/commands/assistant/app_tools/tests.rs)明确不保存正文；要提供原文查看器，应作为另一个明确需求，标明当前文件与历史执行内容的区别。

### 验收重点

- Skill 成功/失败、reference 有路径、未知工具、纯空白字段、旧记录无新字段。
- 运行到完成/失败/停止、父级零操作、操作计数和失败计数。
- 普通行与 details 转换、手动展开保持、键盘焦点和轮询不抢滚动。
- 原生摘要在实时 snapshot 和持久化重开后保持一致；成功、失败和取消不写入正文或原始响应。
- 实施后检查真实聊天与空间表面，并按 UI 工作流验证三档桌面窗口。
