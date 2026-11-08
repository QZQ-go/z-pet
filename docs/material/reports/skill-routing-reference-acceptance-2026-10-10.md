# Skill 总纲与 Reference 按需阅读验收

日期：2026-10-10。关联任务：ZP-2026-0117。基线提交：`5b1158931796da9b4f2e6f9b641dbf25efb6a93c`，验收针对该提交之上的本任务实现。

本报告分别记录独立 Agent 静态审阅、浏览器真实前端模块验证和隔离应用真实模型验收。它们证明的范围不同，不以静态路线或本地模拟回复替代真实模型工具证据。

## 当前结论

- 两个 bundled 入口的中文名称、中文描述、搜索和旧显式 token 回退通过浏览器验证；三档窗口无横向溢出，窄窗口保留搜索、消息输入和发送操作。
- 四种创作请求的资料选择和独立交付点通过静态审阅。审阅发现纯人设流程的交互阶段歧义，已补明确的未请求交互字段处理和研究停止点，JSON 结构保持不变。
- 隔离生产 WebView 的真实历史路由通过 17 项应用检查和 11 项精确证据检查：指南、历史 reference 的成功结果发生在历史查询之前，只有选中会话正文进入后续 provider 请求。四种创作路线是独立 Agent 静态审阅结果，不冒充真实模型生成验收。

## 浏览器环境与方法

Ego TaskSpace **12**，名称 `ZP-2026-0117 Skill routing UI acceptance`，全过程复用 `p1`，只创建这一处 TaskSpace。版本：ego-browser `0.5.1.13`、Chromium `152.0.7977.54`；本机浏览器，DPR 1。Vite 入口为 `http://127.0.0.1:1422`，使用独立端口以保留已有开发服务。

先观察生产 `?view=console-smoke&scenario=ai-list&section=ai` 的 AI 设置参考表面，再验证 Skill 列表。普通浏览器没有原生注册表，因此使用被 Git 忽略的 `local/skill-routing-ui.html`：复用生产 console-smoke 壳、`assistant-skills-panel`、`parsePetSkillFrontmatter` 和注册表 sanitizer，输入来自当前两份真实 bundled `SKILL.md`。仅注册表调用返回合成的 ready builtin 数据；不会读取用户配置、凭据或全局 Skill 目录。

列表 URL：`http://127.0.0.1:1422/local/skill-routing-ui.html?view=console-smoke&scenario=ai-list&section=assistant-skills&sidebar=collapsed`。聊天 URL：`http://127.0.0.1:1422/local/skill-routing-ui.html?mode=chat`。临时 fixture 可按本文方法重建，它不属于产品入口或长期测试 API。

聊天使用生产 `mountPetChatApp`、`createPetChatAiResponder` 和显式调用解析模块，末端 gateway 返回本地确定性事件流。fixture 的 body 使用真实 `SKILL.md` 原文；它不验证 Native 的 frontmatter 剥离、资源发现或 reference reader。测试数据只有“验收桌宠”和本报告中的合成消息，没有真实 provider、历史正文或个人路径。

## 列表、搜索与窗口

列表仅有两条 ready builtin，分别显示：

| Canonical ID | 中文名称 | 调用名 | 中文描述 |
| --- | --- | --- | --- |
| `builtin/zpet-guide` | z-pet 使用指南 | `$zpet-guide` | 解释 z-pet 的常用操作、Skill 可见性、数据边界，并按需查找旧会话。 |
| `builtin/hatch-pet` | 创建桌宠 | `$hatch-pet` | 按需整理角色、设计交互，或从参考图生成、质检、预览并安装桌宠。 |

搜索“旧会话”与 `zpet-guide` 仅显示指南；“创建桌宠”、`hatch-pet` 与英文描述词 `background` 仅显示创建入口；`no-such-skill` 显示空结果。每次输入后焦点仍在搜索框，清空查询恢复两条记录。references 没有额外显示成 Skill 行。

下表均为 CSS 像素，宽度记为 `clientWidth / scrollWidth`；三档横向溢出差值均为 0。1100 档观察到展开导航，820/560 档为收起导航。竖向内容由生产主滚动容器承接。

| Viewport / DPR | document 宽度 | main 宽度 | Skill 行宽度（两条一致） | main 高度 / scrollHeight |
| --- | --- | --- | --- | --- |
| 1100×760 / 1 | 1100 / 1100 | 880 / 880 | 798 / 798 | 716 / 744 |
| 820×620 / 1 | 820 / 820 | 820 / 820 | 738 / 738 | 576 / 744 |
| 560×420 / 1 | 560 / 560 | 560 / 560 | 518 / 518 | 376 / 860 |

已分别检查页面顶部和滚动后的列表截图。两入口名称、调用名、来源标记与中文描述完整；560 档搜索框独占一行，没有遮挡或意外截断。来源和导入操作可通过正常竖向滚动到达。截图仅保存在本机 ignored `local/skill-routing-*`，不提交 Git，不作为永久原始证据。

## 旧 Token 发送边界

通过真实聊天输入框键入并点击发送，观察实际 responder 组装的请求摘要：

| 输入 | 实际加载入口 | 独立 reference 正文 |
| --- | --- | --- |
| `$chat-history 请回顾旧会话` | `builtin/zpet-guide` | 未自动注入 |
| `$character-context 只整理角色设定` | `builtin/hatch-pet` | 未自动注入 |

消息文本保留原 token；成功回复后输入草稿清空，发送按钮在空草稿时禁用。再输入 `$character-context 只整理角色，不开始生成`，跨三档缩放后草稿内容与焦点均保留，560 档对话侧栏自动收起。

| Viewport / DPR | 消息区宽度 | composer 宽度 | 输入框宽度 | 发送按钮边界（right / bottom） |
| --- | --- | --- | --- | --- |
| 1100×760 / 1 | 749 / 749 | 749 / 749 | 723 / 723 | 1055 / 730 |
| 820×620 / 1 | 493 / 493 | 493 / 493 | 467 / 467 | 775 / 591 |
| 560×420 / 1 | 536 / 536 | 536 / 536 | 518 / 518 | 539 / 405 |

每档 document 宽度等于 viewport，输入与发送按钮均在窗口内；消息区、composer 和输入框无横向溢出。截图在 CSS 过渡结束后取得并人工查看，输入、发送和消息区没有相互遮挡。

使用浏览器中同一真实解析模块另验证：可见同名 `import/chat-history` / `import/character-context` 优先；删除 builtin 目标后两种旧 token 均返回无匹配；未知 `$unknown-skill` 也无匹配。这里的同名和缺失来源数据为合成快照，不证明 Native 来源扫描。

## 四种创作路线静态审阅

审阅依据为 [hatch-pet 总纲](../../../src-tauri/resources/skills/zpet-character-production/SKILL.md) 和其三个 canonical references；由承担本次独立验收的 Agent 逐条对照任务意图，不运行图片生成，也不把预期工具序列伪装成模型实际调用。

| 合成请求 | 资料选择 | 独立完成点与边界 | 通过依据 |
| --- | --- | --- | --- |
| “只整理某角色的人设和背景，先给我审阅稿” | 加载 `builtin/hatch-pet`；只读 `references/character-context.md`。只有用户追加交互设计才读 interaction reference。 | 交付身份、来源事实、适配/创作区分、persona、lore、未知项与审阅稿。未请求的 interaction 留空或模板默认并标记尚未规划，不把默认值当已接受；不要求参考图、生成名称或 provider 就绪，不启动 Hatch。 | 总纲的按阶段选择与独立完成规则；character reference 的研究边界、Research discipline、Build the packet 首段及人工映射规则。 |
| “从这张已批准参考图创建一个原创桌宠” | 加载 `builtin/hatch-pet`；读 `references/interaction-design.md` 和 `references/generation-and-install.md`；原创角色无需 character research。 | 先交付并接受角色关系、点击、空闲和禁用状态方案；实际生成才检查名称、单张批准图片及 provider。可以在方案审阅或待确认阶段结束；只有宿主确认后执行生成，安装和启用继续分别确认。 | 总纲明确 original pet 不要求角色研究；generation reference 把既有角色研究设为条件，把每次 start 前的交互审阅设为必要条件。 |
| “只设计点击、空闲和 AI 状态，不生成” | 加载 `builtin/hatch-pet`；只读 `references/interaction-design.md`。已有用户材料作为设计依据，不强制加载角色研究。 | 交付角色关系、上下部点击、空闲、允许/禁止状态与不支持项，等待接受或修改后结束。`head-pat` / `shy` 需明确接受；不要求图片、名称或 provider，不执行 start、install 或 activate。 | interaction reference 的有界词汇、冲突拒绝、实际应用证明要求与最后的独立停止句；总纲把生成 reference 限于生成/交付意图。 |
| “按这个既有角色完整创建，并在审阅后安装” | 加载 `builtin/hatch-pet`；按需读 character → interaction → generation 三份。首次读取被截断时按 `nextOffset` 与 `expectedHash` 续读。 | 研究/适配审阅 → 接受交互方案 → 生成宿主确认 → status/取消或失败恢复 → 检查实际 interaction/origin/routes → prepare_install → inspect/preview/fingerprint → 独立安装确认。只有另行请求并确认才 activate。persona/lore 保留现有人工保存及 trust 路径，不宣称 Hatch 自动持久化。 | character reference 的 review/manual handoff；interaction 的结构证明规则；generation 的 start、status、cancel、QA、prepare_install、preview、install 和 activate 分段。 |

此审阅确认四条路线都有明确选择依据和完成点；不保证任意模型会遵从，也不证明新的真实包已经生成或安装。普通应用问题仍走 `zpet-guide` 的 app-operations / skills-and-storage；历史问题走 guide 的 chat-history reference，本次创作路线不会默认读取它们。

## 聚焦回归

补清研究停止点后，`node ops/check-character-context-boundary.mjs` 通过；四个聚焦 Vitest 文件共 **34 tests passed**：Skill 显式组装、中文展示、控制台 Skill 面板及 character boundary 负例。测试继续覆盖同名优先、缺失目标、中文投影和 sidecar 不接入运行时的边界。

主验收另完成全量 Vitest（329 个文件，4138 passed、1 skipped）、Rust lib（539 passed、13 ignored）及生产构建。它们是整合验收结果，与本报告直接执行的四文件聚焦回归分开记录。

## 隔离应用与真实模型

核对主验收的本地脱敏报告 `local/e2e/chat-history/1791645280928/report.json`：时间 `2026-10-10T15:14:40.931Z`，模型 `deepseek-flash`，状态 `chat-history-run-ok`、phase `complete`、failure `null`。该轮应用检查 **17/17**，精确证据检查 **11/11**，evidence 状态 `chat-history-evidence-ok`。

场景为同一合成桌宠的四个来源会话和第五个当前会话，通过自然语言提出历史问题。真实工具序列为 `skills_list → skills_load → skills_read_reference → ls → read`；精确核验加载的是 `builtin/zpet-guide` 及 `references/chat-history.md`。证据检查器通过关联 `tool_call_id` 确认成功指南和 reference 结果发生在历史查询之前，随后只调用 `zpet-history:/` 的逻辑 `ls` / `read`。两次历史查询成功，回复 244 字符、引用实际来源，四个来源会话和当前会话选择均保持不变。

一个完成的 Pi 请求包含 6 个 provider turns：前五轮 `historyMarkers=[]`，第六轮只有 `selected-first`。全部轮次没有未选来源正文；初始请求没有历史正文；选中来源的事实只在读取成功后的请求进入。`coverage.relevantComplete=true`、`incompleteProviderTurns=[]`、`incompleteMessages=[]`。`warningCount=2` 是工具 schema 采集提示，不是 message omission 或 provider 正文缺口；精确完整性检查已通过。

排障时曾发现指南中裸 `workflow data:` 被既有 debug 日志的 `data:` URI 脱敏规则替换；已将公开指南措辞改为 workflow material，最终六轮正文完整性通过。此处记录的是日志采集修正，不把曾被替换的诊断正文当作完整模型证据。最终结论以本轮的精确报告为准。

环境构建发现 Tauri CLI 基线 `2.10.1` 与 Rust crate `2.12.2` 不一致，隔离 harness 使用临时 npx wrapper 的 `--ignore-version-mismatches` 选项构建；没有修改 package 元数据。这一绕过属于本次验收的环境限制。

隔离 profile 在验收后清理；脱敏报告和本地截图不提交 Git，原始运行证据不承诺永久保留。本文保存了可重放的合成方法与最终脱敏结论。

真实图片生成、安装/启用、Windows 实机、DComp 及用户私有 Skill/会话未由本报告验证。四路创作结论来自独立 Agent 审阅，旧 token 的确定性回复来自浏览器 fixture，历史查询结论来自真实模型与生产 WebView；三个范围分别成立。本地截图与 fixture 可在任务审阅后清理。

## dev 整合复核

实现提交 `78bb3483` 与 `dev` 基线 `4ee31dfb` 在任务工作树整合。共同修改只有资料索引、任务看板与 AI 聊天产品说明；资料索引保留双方报告，任务看板重新生成，产品说明的独立段落自动合并。代码未出现合并冲突。

按整合后的 lockfile 执行 `npm ci`，包含 `dev` 新增的 lucide 依赖与 Tauri API 版本。复核结果：`npm test` 为 **333 文件 / 4,188 passed / 1 skipped**；`cargo test --lib` 为 **539 passed / 13 ignored**；`npm run build`、`npm run docs:check`、`git diff --check` 通过。这里记录的是整合回归，真实模型、WebView 与浏览器视觉证据仍为上文对应基线的验收。

用户要求合入 `dev` 后清理任务工作树、任务分支及 1422 验收服务。该工作树内的本地截图、fixture、构建产物和脱敏运行报告属于临时资源；本文保留方法、度量和结论，不承诺清理后原始路径仍可访问。
