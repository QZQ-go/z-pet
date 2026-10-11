ID: ZP-2026-0117
Kind: maintenance
Priority: P1
Title: 内置 Skill 总纲收敛与 Reference 按需阅读
Owner: qzq
Created: 2026-10-10
Updated: 2026-10-10
Scope: bundled skills, native skill references, Pi app tools, invocation compatibility, WebView verification
Source: 2026-10-10 用户确认总纲与按需阅读方向，本轮要求单开工作树推进完成
Depends-On: -
Related: ZP-2026-0081, ZP-2026-0110, ZP-2026-0115, ZP-2026-0109.4, ZP-2026-0109.8, ZP-2026-0083

# 内置 Skill 总纲收敛与 Reference 按需阅读

## 当前交接摘要

2026-10-10 已在独立工作树 `.worktrees/zp-2026-0117`、分支 `codex/zp-2026-0117-skill-routing-and-reference-loading` 完成实现与验收。bundled discovery 只保留 `zpet-guide` / `hatch-pet` 两个入口，详细资料迁入六份 reference；旧显式 token 在没有实际同名 Skill 时回退到对应 builtin。

`skills_read_reference` 已接入 Native / Pi 应用工具契约 v5（worker 传输仍为 v6），执行注册表约束、路径与文件身份校验、有界分页、哈希续读、取消、预算和低敏审计。完整前端测试、构建、文档检查与 Rust 全量通过；隔离真实 WebView 历史验收生产 17/17、精确证据 11/11，三尺寸浏览器 UI 与四路由独立审阅通过。任务完成，证据和限制见 [验收报告](../../material/reports/skill-routing-reference-acceptance-2026-10-10.md)。交付分支为 `dev`，按用户要求在整合后清理任务工作树、任务分支和临时验收资源。

## 已确认目标

1. 默认内置列表只保留 `zpet-guide` 和 `hatch-pet` 两个入口，分别承接应用使用与桌宠创作。外部来源和用户导入的 Skill 继续按现有注册表规则展示。
2. `SKILL.md` 只保留职责、任务选择依据、共同边界和文档路由；详细步骤、格式和示例放在相关 reference。进入 Skill 后不自动加载全部资料。
3. Agent 判断当前需要哪个阶段、读哪份资料和何时结束。宿主负责验证读取目标、返回有界文本，不在业务代码中用关键词决定该读哪个创作阶段。
4. 用户可以单独检索历史、整理角色、人设或交互方案；只整理资料不自动启动生成。完整创建请求按需串联研究、交互设计、生成和安装。
5. 保持已有历史只读边界、persona / lore / interaction 分层和生成、安装、启用的独立确认。总纲或 reference 的加载不增加执行权限。

## 当前事实与实现入口

| 领域 | 当前事实与实现入口 |
| --- | --- |
| 两个总纲 | [内置 skills](../../../src-tauri/resources/skills/) 下仅 `zpet-guide` / `hatch-pet`；六份 `references/` 资料按使用、存储、历史、角色、交互及生成安装职责独立阅读 |
| 注册与加载 | [skills.rs](../../../src-tauri/src/commands/skills.rs)、[constants.rs](../../../src-tauri/src/commands/skills/constants.rs)：`skills_load` 重验可见 / ready 与入口指纹，只返回剥离 frontmatter 的正文，正文上限 16 KiB，不返回目录和额外文件 |
| 资源保留 | [import.rs](../../../src-tauri/src/commands/skills/import.rs) 已复制嵌套资料；[tauri.conf.json](../../../src-tauri/tauri.conf.json) 打包整个 `resources/skills/`，无需另建资源复制产线 |
| 文件相对路径 | [file-tools.mjs](../../../ops/pi/file-tools.mjs)、[assistant/files.rs](../../../src-tauri/src/commands/assistant/files.rs)：通用 `read` 的相对路径属于 pet workspace，没有 Skill 相对根；imported skills 还处于 app-private 数据区 |
| Native 应用工具 | [assistant/app_tools.rs](../../../src-tauri/src/commands/assistant/app_tools.rs)、[assistant/mod.rs](../../../src-tauri/src/commands/assistant/mod.rs)：新 reader 复用本地执行、任务预算、只读、取消与审计；失败和取消也保留经校验的 Skill / 相对路径身份 |
| Pi 工具契约 | [app-tools.mjs](../../../ops/pi/app-tools.mjs)、[app-tools.test.mjs](../../../ops/pi/app-tools.test.mjs)：工具声明、模型说明、参数与结果字段白名单；应用工具契约版本为 5，worker 传输版本为 6 |
| 显式调用与展示 | [pet-skill-chat-assembly.ts](../../../src/skills/pet-skill-chat-assembly.ts)、[pet-skill-contract.ts](../../../src/skills/pet-skill-contract.ts)、[assistant-skills-panel.ts](../../../src/console/assistant-skills-panel.ts)：当前可见同名 Skill 优先，旧 token 才回退到 builtin；中文展示字段不改变 canonical name |
| 历史检索验收 | [chat-history-evidence.mjs](../../../ops/chat-history-evidence.mjs)、[run-chat-history-e2e.mjs](../../../ops/run-chat-history-e2e.mjs)、[history-worker.integration.test.mjs](../../../ops/pi/history-worker.integration.test.mjs)、[history_integration_tests.rs](../../../src-tauri/src/commands/assistant/history_integration_tests.rs)：按 tool_call_id 验证 guide -> 精确历史 reference -> 有界历史查询，继续检查未选会话隔离 |
| 角色边界检查 | [check-character-context-boundary.mjs](../../../ops/check-character-context-boundary.mjs) 及测试读取新入口和 `hatch-pet/references/character-context.md` 中的唯一 JSON 审阅模板；[ADR 0008](../../KB/decisions/0008-character-context-research-sidecar.md) 的研究 sidecar 决策继续有效 |

结构参考来自本机 `nas`、`zpet-personal-ops`、`personal-media-gen`：入口说明何时读哪个 reference，只有任务跨域时才组合阅读。共享实现仅借用组织方式，不复制个人主机、目录、凭据或运行默认值。

## 总纲与资料组织

建议按现有职责拆分以下资料；开发时可合并没有独立阅读价值的短章节，避免机械拆出大量小文件。

```text
resources/skills/
  zpet-guide/
    SKILL.md
    references/
      app-operations.md
      skills-and-storage.md
      chat-history.md
  hatch-pet/
    SKILL.md
    references/
      character-context.md
      interaction-design.md
      generation-and-install.md
```

| 入口 | 路由规则与独立完成点 |
| --- | --- |
| `zpet-guide`，中文展示为「z-pet 使用指南」 | 常用操作读 app-operations；Skill 状态 / 数据归属读 skills-and-storage；旧会话事实读 chat-history。创作问题只解释或转入 hatch-pet，不复制角色研究流程 |
| `hatch-pet`，中文展示为「创建桌宠」 | 既有角色 / IP 或人设背景整理读 character-context；点击、空闲、AI 状态设计读 interaction-design；实际生成、预览、安装读 generation-and-install。可在任一资料交付点结束，原创建流程的确认节点继续生效 |

入口 description 必须覆盖其真实自然语言触发场景，包括「今天上午聊过什么」和「整理某角色的人设」。总纲提供选择标准与相关链接；没有角色资料需求时不强制研究，没有生成需求时不读取和执行生成步骤。参考图、生成名称及 provider 就绪检查只属于实际生成阶段，不能阻止纯角色资料整理。长 reference 提供目录或稳定标题，支持局部读取和续读。

## Reference 读取契约

新增本地只读应用工具 `skills_read_reference`，复用 Skill 注册表和现有应用工具通路，不经过任意文件路径审批或前端确认卡。

- 参数以 `skillId` 和 `path` 为必填；`path` 是所选 Skill 内 `references/` 下的相对 Markdown / 文本路径。可选 `offset` / `limit` 使用已有 `read` 的 1-based 行号语义；首次读取从第 1 行开始，`offset > 1` 的续读或章节跳读必须携带前次结果的 `expectedHash`，缺失或失配明确失败。
- 每次重新检查 Skill 当前可见、ready、来源可用和入口指纹。外部源关闭、导入移除、发现描述符与实际入口指纹不匹配或资源缺失返回明确失败，不退回任意磁盘读取。此检查验证当前注册版本，不承诺跨调用目录快照；返回的资源哈希保证同一资料续读一致，总纲发生版本差异时 Agent 重新加载总纲再判断路由。
- 以注册表拥有的目录解析目标。允许既有 import 根链接语义，但目标及中间目录不得通过 `..`、绝对路径、Windows / UNC 路径或内部链接逃出该 Skill 的 reference 根。复用现有文件身份校验，覆盖审批 / 准备到实际打开之间的路径替换。
- 只读普通 UTF-8 文本文件。脚本、assets、二进制、设备文件、其他 Skill 目录与任意 app-private 数据不属于该工具。严格限制文件大小、读取量和 UTF-8 结果大小，复用现有有界读取模式；单次正文不超过现有 16 KiB Skill 文本预算。
- 成功结果包含 canonical `skillId`、相对 `path`、入口 `fingerprint`、资源 `hash`、`content`、`totalLines`、`nextOffset` 与 `truncated`。返回完整性和续读位置必须与实际片段一致；哈希不符时不能拼接新旧版本，单行超过返回预算时沿用 `line-too-large` 明确失败，不产生无法前进的续读位置。
- 失败结果只有明确失败码，不携带正文或真实磁盘目录。正文仍是引用资料，不可授权操作；普通审计只记录 Skill / 相对资源身份、结果、大小与指纹，不另存 reference 正文。
- 新工具进入现有应用工具调用预算、任务只读策略、取消与审计。新增工具契约同步 Native / Pi 版本和返回白名单；不因增加一个工具改变 worker 传输协议或 Tauri 窗口权限。

现有 `skills_load({skillId})` 继续只加载入口，不递归跟随链接；无需新增全量资源扫描、资源注册表或通用目录浏览工具。具体字节、行数和文件读取上限在第一阶段沿用现有常量确定并做跨语言一致性测试，不以提高上下文上限代替按需读取。

## 迁移与兼容

- 先交付 reader，再迁移正文。最终 bundled discovery 只有两个 ready 内置条目，不保留两份可见的旧 wrapper Skill。
- 保留 `zpet-guide` / `hatch-pet` canonical name 与 ID。旧 `$chat-history` / `$character-context` 显式 token 用轻量 built-in 别名分别解析到两个入口，后续资料仍由 Agent 依路由选择；不硬编码 reference 自动注入。
- 别名只在没有实际可见、ready 的同名 Skill 时回退，且目标必须是相应 builtin，避免抢占用户导入或全局同名 Skill。只处理用户的本次调用，不改写历史消息或 registry 持久化格式。
- 工具调用和验收使用两个 canonical ID；旧工具 ID 不作为新的可见 registry 条目。旧调用失败时通过已有刷新 / `skills_list` 路径重新定位，不自动替换失败操作。
- 删除旧入口前更新根指南、Pi 文件工具说明中的 `load chat-history` 提示、测试 fixture 和历史证据检查。验收改为证明「zpet-guide 总纲加载 -> chat-history reference 成功返回 -> 有界历史查询」，不能只把常量换成新 ID 就宣称按需阅读已验证。
- 将角色模板、研究和人工映射规则移入 hatch-pet 的 character-context reference，交互词汇只在对应 reference 维护。保留 hatch-pet 总纲的研究 sidecar / unsupported 声明，将格式 / 版本与唯一 JSON 示例校验指向迁移后的 reference；更新 boundary lint、其负例和仓库维护 Skill 的 canonical 位置，继续拒绝 sidecar 进入运行时 / package 契约。

## 分步交付

### 1. 只读 Reference 工具与契约

- [x] 实现注册表目录解析、有界资料读取、哈希 / 分页和失败码；覆盖 builtin、import copy / link、global sources。
- [x] 接入 Native 本地 app tool、Pi schema / 校验 / 模型说明、能力列表、版本、预算、只读、取消和审计。
- [x] 完成有效读取、失效来源、路径逃逸、文件替换、多字节预算与版本变更的定向测试。

完成结果：通过实际应用工具通路可读已发现 Skill 的 reference，范围外文件被拒绝；`skills_load` 仍只加载入口。reader 完成后才迁移原四入口。

### 2. 两个总纲与正文迁移

- [x] 按职责迁移资料、删除重复步骤，编写两个短总纲与自然语言触发描述，核对入口链接和所有相对路径。
- [x] 迁移角色 JSON 模板和对应 boundary lint / 测试，更新仓库 z-pet-character-context 维护流程。
- [x] 移除两个旧 bundled 入口，接入旧显式 token 回退；更新根指南与 Pi 文件工具的历史路由提示。
- [x] 核对安装资源、copy / link 导入和前端注册表投影，防止只在源码目录中可读。

完成条件：关闭外部源时控制台和模型元数据均只有两个内置入口；references 不作为独立 Skill 被发现，正文不会因机械拼接而截断。

### 3. 路由行为与回归验收

- [x] 更新 Native / Pi history integration 与证据工具，校验 root / reference 成功结果发生在历史查询之前，并保持未选会话正文不入上下文。
- [x] 用独立 Agent 或受控模型场景验证「只整理角色」「原创桌宠」「仅设计交互」「完整创建」的资料选择和完成点。
- [x] 在隔离 WebView 用自然语言执行合成历史检索，保留关联 tool_call_id 的精确证据；验证仅查看使用说明不调用历史数据库或生成工具。
- [x] 按 UI 工作流核对助理 Skill 列表的两项展示、搜索、中文描述和旧 token 操作；默认 WebView，DComp 不作为验收门禁。

完成条件：Agent 根据当前请求自行选择资料；既没有漏读所需契约，也不默认加载全部 reference，不把资料整理升级为未经请求的生成。

### 4. 文档与收尾

- [x] 执行 `npm test`、`npm run build`、`npm run docs:check`、相关 Native Rust 测试及 `git diff --check`。
- [x] 回填助理工作空间、聊天框架、角色 sidecar 与 Hatch 架构的实际入口和行为；补充 Pi 工具说明及验收报告。
- [x] 登记真实验证环境、路由、未覆盖项与关键证据；更新交接摘要，全部验收通过后移动到 `done/` 并生成任务看板。

## 验收矩阵

| 场景 | 必须证明 |
| --- | --- |
| 默认列表与 metadata | 仅两个 ready 内置入口；外部 / 导入来源依原政策展示；reference 不成为额外注册条目 |
| 普通应用使用问题 | 只加载总纲与相关使用资料，不查询历史、不启动 Hatch |
| 「今天第一次聊天说的计划是什么」 | 自然语言选择 guide 和历史 reference；再使用 zpet-history:/ 查询、引用实际消息；未选会话正文不入模型请求 |
| 「只整理某角色的人设和背景」 | 选择 character-context 并返回研究 / 适配审阅稿，不进入生成；persona、lore、interaction 和未知事实分开 |
| 原创角色、仅交互设计、完整创建 | 原创角色不强制 IP 研究；交互任务独立结束；完整创建按需组合资料，继续验证实际 interactionProfile 与包预览 |
| 旧 token 和用户同名 Skill | 两个旧 builtin token 可回退；实际可见同名 Skill 优先；未知 token / 缺失目标不伪装加载成功 |
| builtin / copy / link / global | 同一 reader 在有效来源下读取相对 reference；外部源关闭、移除、非 ready、入口改变、缺文件明确失败 |
| 路径与身份边界 | 绝对 / 父级 / Windows / UNC 路径、链接逃逸、跨 Skill 和打开前替换均拒绝，无范围外正文或真实目录返回 |
| 长文本与并发变化 | 多字节预算不超限，分页可续读；offset > 1 缺 hash、hash 失配和超长单行明确失败，不将局部或失败当完整正文；入口指纹不冒充目录快照 |
| 工具生命周期 | Native / Pi 参数、返回字段与版本一致；appTools 关闭不注册新工具；只读策略、取消、调用预算和低敏审计有效 |
| Sidecar 回归 | 迁移后的 JSON 模板仍由 lint 校验；负例继续阻止运行时 / manifest 接入；生成成功不等于 persona / lore 已保存 |

模型行为验收优先采用合成资料、loopback fixture 和隔离 profile；真实 provider 历史验收沿用既有 harness，记录所选路线与实际结果。生成分支首期用受控工具结果验证路由与确认，不要求消耗图片额度重新生产素材。UI 验证遵守 [z-pet-ui-workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md)，截图不提交 Git，关键证据保留脱敏报告和可重放步骤。

## 范围、风险与回滚

本任务不增加 sidecar parser / compiler、persona / lore 自动安装、长期记忆、历史全文导出、任意 Skill 文件执行、业务关键词路由器、全量 reference 预注入或新的 Tauri 权限。不会修改个人 Skill 仓库、用户原始资料或私有目录布局。

已完成的 ZP-2026-0081、0110、0115 与 ADR 0008 是基线，不重开原任务。新增只读资源工具的访问边界必须在 PR 中说明并由维护者 review；不把读取 capability 扩展描述为无行为变化。

主要风险是路径 / 链接逃逸、分页版本混用、入口合并后无法自然触发、旧 token 与用户同名 Skill 冲突，以及测试仅更新 ID 却没有验证 reference 实际读取。由上述边界测试和模型工具证据逐项验证。

reader 与内容迁移已完成统一验收，完整改动由 Git 提交保留。回滚时先恢复四份原入口与旧验收，再关闭 / 移除新 reader 及别名接线；不保留只有相对链接却无法读取资料的中间版本。回滚不删除导入 Skill、用户会话、研究稿、persona 或 `.zpet` 数据。

## 实施与验收记录

- 2026-10-10：用户确认总纲与按需阅读方向，完成事实核对并登记开发计划。当前验证仅针对任务文档及索引，不代表新工具、正文迁移或运行时验收已经完成。
- 2026-10-10：用户要求单开工作树推进完成。实现 Reference reader 与契约 v5，收敛两入口，迁移模板、兼容 token、历史 fixture / 证据与长期文档。只读独立审查修正 Native/Pi 路径大小写、空 stem、控制字符、行数上限及失败 / 取消审计身份；来源失效、同内容同 mtime 文件替换、中间目录替换和 54 KiB 多字节四页拼接均有回归覆盖。
- 2026-10-10：完整前端测试 329 文件 / 4,138 passed / 1 skipped，Rust 全量 539 passed / 13 ignored；`npm run build`、`npm run docs:check`、`git diff --check` 通过。初轮现有 worker 生命周期用例失败，单独复跑与最终全量均通过，未修改该用例。
- 2026-10-10：隔离真实 WebView 运行 `1791645280928` 得到 `chat-history-run-ok`，生产 17/17、精确诊断 11/11。工具顺序 `skills_list -> skills_load -> skills_read_reference -> ls -> read`，仅两次历史查询；6 轮请求前五轮无历史正文标记，第六轮仅 selected-first，其他源会话正文全程缺席。回复 244 字符且引用实际来源，四源会话与 activeSession 未变。详细合成 profile 已清理，仅保存脱敏报告。
- 2026-10-10：浏览器 TaskSpace 12 在 1100×760、820×620、560×420 验证两项中文展示、搜索、空态与旧 token / 同名优先，横向溢出为 0；四场景由独立 Agent 审阅，纯人设整理完成点已明确。浏览器 fixture 和静态审阅与真实模型证据分别标注，不消耗图片生成额度。
- 2026-10-10：验证环境为 macOS Apple Silicon / WebView。仓库 JS Tauri 2.10.1 与 Rust Tauri 2.12.2 有既有版本差异，验收用临时 CLI wrapper 加 `--ignore-version-mismatches`，未修改依赖或配置。Windows 未实机验证，DComp 按仓库默认规则跳过；正式资源工具访问边界仍需维护者 PR review。
- 2026-10-10：用户要求合入 `dev` 后清理。实现提交为 `78bb3483`；在任务工作树整合 `dev` 基线 `4ee31dfb`，保留双方资料索引并重新生成任务看板。按最新 lockfile 执行 `npm ci` 后，全量前端测试 333 文件 / 4,188 passed / 1 skipped，Rust 全量 539 passed / 13 ignored，构建、文档检查与差异检查通过。主工作区五个未提交文件与任务修改不重叠；本轮整合范围不包含这些文件。持久脱敏报告保留，临时验收资源随任务工作树清理。
