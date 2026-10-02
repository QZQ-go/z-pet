ID: ZP-2026-0091
Kind: feature
Priority: P1
Title: AI 设置首配界面与服务商选择简化
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-02
Scope: console, ai, ui
Source: 2026-09-27 AI 模型配置开源发行审计；OpenBitFun / ZCode 对标
Depends-On: ZP-2026-0086, ZP-2026-0087, ZP-2026-0088
Related: ZP-2026-0029, ZP-2026-0033

# AI 设置首配界面与服务商选择简化

## 目标

降低第一次选择服务商、填写 Key、选择模型和处理失败的认知负担，让设置页优先回答“桌宠现在是否能聊天、下一步该做什么”。

## 当前事实与入口

- [provider picker](../../../src/console/ai-settings-provider-picker.ts) 首屏只展示推荐服务（OpenAI、Anthropic、Google Gemini、DeepSeek、智谱 GLM BigModel 通用、Ollama），完整目录通过搜索或“更多服务”进入；搜索索引覆盖服务名、服务说明（note）、推荐 / 默认模型、认证方式和本地 / 云端 / 自定义标签，不包含 provider / preset id。
- [form dialog](../../../src/console/ai-settings-form-dialog.ts) 保持“服务商选择 → 连接首配”两段式；连接表单主层是连接名称、服务商、Key、API 地址（摘要 / 编辑）与测试模型，高级兼容设置折叠，“管理模型”独立二级窗口。
- [configuration card](../../../src/console/ai-settings-configuration-card.ts) 按状态给出主动作：可聊天状态（未验证 / 已验证 / 凭据不可读）显示“开始聊天”，缺 Key 显示“填写 API Key”，智谱端点错配显示“修复地址”，最近测试失败显示“修复连接”；更多菜单包含“开始聊天（修复态）/ 查看概览 / 删除并清除本机 Key”。

## 计划分步交付

1. 首屏只展示少量推荐路径，完整服务商通过搜索和“更多服务”进入。（已实现）
2. 搜索扩展到描述、模型、认证方式和本地 / 云端标签。（已实现）
3. 将“连接首配”和“模型管理”“高级兼容设置”拆成渐进式步骤。（结构已具备并测试锁定：主表单不含模型管理与高级字段，二者分别为独立窗口 / 折叠区）
4. 连接列表显示“可聊天 / 未验证 / 缺 Key / 地址错误 / 最近失败”，提供直接修复入口。（已实现；状态判定复用 0089 `resolveAiConnectionVerification` 与 0090 `getAiZhipuEndpointMismatch`，修复方向复用 `resolveAiConnectionFailureRecovery` / `getAiZhipuRouteRepairAdvice`）
5. 对已保存连接提供“开始聊天”“测试”“编辑”“删除并清除凭据”等清晰动作。（已实现；“开始聊天”只打开聊天窗口，不改写连接 / 会话级选模）

## 验收标准

- [x] 首次用户无需理解 provider id、apiFormat 或 endpoint path 即可完成推荐路径。
- [x] 560×420、820×620、1100×760 下首配表单不产生横向溢出，焦点和返回路径可用。
- [x] 高级字段不会阻塞普通云端和本地服务首配。
- [x] 失败状态都有就地恢复动作，不要求用户重新创建连接。
- [x] 视觉验收遵守 [z-pet UI workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md)。

## 实现与测试摘要（2026-09-29）

代码：

- `src/console/ai-settings-provider-picker.ts`：推荐首屏 + “更多服务（N）”展开 + 搜索接管目录；搜索文本由 `buildAiServicePresetSearchText` 生成（displayName / 分组标签 / 认证方式标签 / 默认与推荐模型 / note），不含 provider id；展开 / 收起 / 搜索均为就地 hidden 更新，不触发整页重渲染。
- `src/console/ai-settings-configuration-card.ts`：新增 `resolveAiConnectionCardRepair`，把 verification 五态 + 智谱端点错配映射为卡片主动作（`data-ai-configuration-repair` + `data-ai-configuration-repair-field`）与就地提示行（`data-ai-connection-repair-hint`，地址错配另有 `data-ai-connection-address-error`）；缺 Key 状态不重复长说明（摘要行 + 主动作已表达）。更多菜单删除项更名为“删除并清除本机 Key”，删除确认框语义（ZP-2026-0085）不变。
- `src/console/ai-settings-panel.ts`：新增“开始聊天”（`openPetChatWindow()`，不触碰 lastUsed / defaultChat / 会话选模）与“修复连接”（复用编辑入口并按修复字段聚焦 Key 输入 / API 地址输入（必要时先展开地址编辑）/ 测试模型选择器 / 高级兼容折叠区）。
- `src/styles/console-ai-settings.css`：推荐分组、更多服务链接式入口、完整目录分隔线；卡片动作列允许换行（`max-width: 348px`）与两行截断的就地修复提示。

测试（`src/console/ai-settings-panel.test.ts`，96 项全部通过）：

- 重写“服务选择器”用例：首屏 6 个推荐、完整目录默认收起、“更多服务”展开 26 项、返回选择器回到收起态。
- 重写“搜索空结果恢复”并新增“搜索覆盖描述 / 模型 / 认证方式 / 本地云端标签且不含 provider id”（`qwen-dashscope`、`custom-openai-compatible` 无命中）。
- 更新“不区分大小写搜索”：`dEePsEeK` 命中 DeepSeek 及以 DeepSeek 系模型为推荐的 SiliconFlow / OpenCode Go。
- 新增卡片动作用例：可聊天状态“开始聊天”不改会话选模（mock `openPetChatWindow`）；缺 Key“填写 API Key”聚焦 Key 输入、聊天降级到更多菜单；智谱 Coding 预设指向通用地址时卡片出现“地址错误”行与“修复地址”（聚焦地址输入）；最近失败的修复方向行来自 0089 契约（model-unavailable → 修复方向：模型，聚焦测试模型选择器）。
- 更新更多菜单项期望（删除 → 删除并清除本机 Key）。

## 真实页面 QA 记录（2026-09-29，未提交截图）

入口：worktree dev server `http://127.0.0.1:1421/?view=console-smoke&scenario=<ai-empty|ai-list|ai-edit|ai-models>`（主工作区 dev server 占用 1420，QA 用 1421；CDP 驱动真实 Chrome 143 headless）。三档 viewport 均为 DPR 2：1100×760（innerHeight 673）、820×620（533）、560×420（333）。

- 横向溢出：12 组页面检查 `documentElement.scrollWidth <= clientWidth` 全部通过；对话框 body（`.pet-ai-config-dialog__body`，唯一滚动域）`scrollWidth === clientWidth`（718 / 718、510 / 510），无横向溢出。窄档对话框纵向滚动归属 dialog body（如 ai-models 560 档 body 1255/169）。
- 服务商选择器（ai-empty 三档）：默认可见 6 个推荐；搜索“本地”→ ollama / lm-studio / llama-cpp / vllm；“glm-5.3”→ 4 个智谱预设 + OpenCode Go；“更多服务（20）”展开 26 项并变为“收起推荐以外的服务”；连续 18 次 Tab 后焦点仍在对话框内；Escape 关闭且焦点回到页头“添加连接”。
- 连接列表（ai-list 三档）：三张卡分别呈现 未验证→“开始聊天”、未验证→“开始聊天”、已保存·待填写 API Key→“填写 API Key”（更多菜单含“开始聊天 / 查看概览 / 删除并清除本机 Key”）；更多菜单打开后焦点进入首项，Escape 关闭并恢复触发按钮焦点。
- 编辑 / 模型管理窗口（ai-edit、ai-models 三档）：Escape 关闭后焦点恢复到对应卡片的“编辑”按钮（aria-label 验证）。
- 视觉检查（截图仅本地保留）：推荐首屏 2 列网格整齐；展开态分组可扫读、无截断；560 档连接卡动作一行排布不溢出；编辑表单窄档 label / 输入对齐、底部操作完整。

窄屏复验修复（2026-09-29）：初次复查发现 `560×420` 服务商卡片的箭头因响应式规则漏掉第三列而换行到卡片左下角；`src/styles/console-responsive.css` 已恢复窄屏卡片的“图标 / 文本 / 箭头”三列。修复后在 `1100×760`、`820×620`、`560×420`（DPR 2）逐档复验，卡片高度稳定、箭头保持同一行、页面与对话框无横向溢出。

## 阶段审核收口（2026-09-29，独立审查 approve_with_suggestions）

1. **“更多服务（N）”数量与展开语义一致**：展开列表改为只渲染推荐以外的服务（20 项），推荐组展开后保持可见；收起 6 + 展开新增 20 = 26，与标签“更多服务（20）”精确一致，且每个服务在 DOM 中只出现一次（推荐与其余目录不重复）。测试锁定“标签数量 === 展开后新增项数”与“展开 ID 无重复”。
2. **搜索覆盖完整目录**：搜索改为跨“推荐组 + 展开列表”统一过滤——推荐服务由推荐组承载，不会因完整列表只含剩余服务而搜不到（`gemini-2.5-pro` / `claude-haiku-4-5` / `ollama` / `deepseek-v4-pro` 均只命中对应推荐服务，测试锁定）。
3. **note 进入索引的取舍评估**：保留服务说明（note）作为“描述”搜索维度。泛词（如“自定义”）除命中自定义服务本身外，还会命中说明中明确提到可改用自定义兼容服务的预设（Ollama、火山方舟、百度千帆）——这些命中与其说明内容真实相关，可接受；未回退到 provider id 搜索（`qwen-dashscope`、`custom-openai-compatible` 仍无命中）。测试锁定“自定义”至少命中自定义服务与 Ollama。

真实页面复验（同日，1421 端口 + CDP Chrome，三档 DPR 2）：收起 6 / 展开 26、DOM 26 个唯一服务、推荐展开后仍可见、“收起推荐以外的服务”往返正常；搜索“本地”→ 4 本地预设、“glm-5.3”→ 4 智谱 + OpenCode Go、“gemini-2.5-pro”→ 仅 Gemini、“自定义”→ 自定义服务 + 3 个说明相关预设；Tab 圈定、Escape 关闭与焦点恢复、无横向溢出（12 组页面 + 对话框检查 0 违例）。

## 非目标、风险与回滚

- 不复制 OpenBitFun 或 ZCode 的完整界面，只借鉴短列表、集中编辑、模型管理分离和首启入口。
- 不改变已经完成的多连接和会话级选模语义。
- 风险：推荐首屏是产品选择（openai / anthropic / gemini / deepseek / zhipu-glm / ollama），维护者可要求调整清单；搜索索引包含 note 文案，目录 note 更新会改变命中集合（测试已锁定代表性查询）。
- 回滚：还原上述四个前端文件即可，不涉及 store / gateway / native 变更。

## 证据与回执

- `npx vitest run src/console/ai-settings-panel.test.ts`：96 passed。
- `npm test`：289 files / 3307 passed（worktree 需先 `npm install`，否则 ops/pi 依赖门禁因缺少 node_modules 误报）。
- `npm run build`：通过（tsc + vite build）。
- `npm run docs:check`、`npm run docs:index`、`npm run check:submodules`：见任务提交前记录。

## 长期结论回填

- `docs/design/control-console-ui-design.md`「AI 设置的当前流程」已更新为推荐首屏 + 搜索 / 更多目录与卡片主动作语义。
- `docs/architecture/ai/ai-provider-configuration.done.md` 已更新 0091 已验收行为，并补充用户配置体验中的推荐首屏描述。

## 收尾记录（2026-10-02）

- 审核结论：验收通过，移入 `done/`。
- 审核依据：五项验收标准均已勾选；96 项面板测试、全量构建 / 文档门禁、三档 DPR 2 真实页面 QA、焦点恢复和无横向溢出检查均有记录，长期设计与架构结论已回填。
