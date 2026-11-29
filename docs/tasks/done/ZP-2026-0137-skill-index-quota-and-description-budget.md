ID: ZP-2026-0137
Kind: risk
Priority: P1
Title: Skill 自动索引名额分配与描述预算调整
Owner: qzq
Created: 2026-10-23
Updated: 2026-10-23
Scope: skills, context-assembly, chat, console
Source: 2026-10-23 会话中的真实请求快照核对与行业机制调研
Parent: -
Children: -
Depends-On: -
Related: ZP-2026-0081, ZP-2026-0110, ZP-2026-0117, docs/material/reports/companion-context-relevance-research-2026-10-23.md

# Skill 自动索引名额分配与描述预算调整

## 当前交接摘要

2026-10-23 会话中确认一项已存在的机制问题：Skill 自动索引（system prompt 中的 `Z-PET SKILL INDEX`）的名额按来源扫描顺序截断，本机 39 个 ready 的外部 Skill 中只有字母序最靠前的 6 个进入每轮请求。日常事务类 Skill（`nas`、`magnet-debrid`、`server-ops`、`anime-resource-search` 等）全部不可见，与 ZP-2026-0081 记录的「桌宠应能读取并调用可复用工作流以协助日常事务」方向相反。

已完成（2026-10-23）：问题定位、机制演进追溯、行业机制对照、方案 A 参数测算，以及本轮实现——契约与常量、装配压缩、TS/Rust 测试、真实数据实测核对、架构与产品文档回填。实现后的机制与实测数值见「已选方案（实测修订）」与「证据与回执」。

与实现前的记录有一处偏差：单条描述上限由 120 字符改为 100 字符，条数上限由 32 改为 40。原因是实测发现 120 字符下 `server-ops`（第 34 行）仍在索引外，与验收标准的覆盖口径不符；改回 120 / 32 只需改 `PET_SKILL_LIMITS` 两个值并同步本文，代价是尾部 11 条再次不可见。

本任务不承诺「索引越大越好」。已选方案**不提高** `metadataMaxChars`，扩容只来自压缩单条描述。

## 问题陈述（修复前基线）

修复前每轮 system prompt 的 Skill 索引由两条硬上限约束：`metadataMaxSkills: 8` 与 `metadataMaxChars: 4000`。装配时按来源顺序取前 N 条，**没有任何相关性、使用频率或用户优先级排序**：

```text
assemble_snapshot          builtin → import → global（global 为目录扫描顺序，即字母序）
build_chat_snapshot        截取前 16 条（CHAT_SNAPSHOT_MAX_SKILLS）
assemblePetSkillMetadataSection  再截取前 8 条 / 4000 字符（PET_SKILL_LIMITS）
```

在单机安装多个外部 Skill 的真实规模下，这个策略退化为「字母序决定谁能被模型看见」。本机实测：`ai-*` 前缀的 6 个创作类 Skill 占满了全部 global 名额，`nas`、`magnet-debrid` 等日常操作类 Skill 一条都进不去。模型看不到某个 Skill 存在，就不会去 `skills_list` 查询它，因此「按需加载」对这些 Skill 实际不可达。

`6f26328e`（simplify skill availability model）之后，单个 Skill 不再保存 `off` / `explicit` / `auto` 状态，用户也失去了把不常用 Skill 请出索引的手段——唯一开关是关闭整个外部来源。

## 当前事实与证据

| 项目 | 事实 | 入口 |
| --- | --- | --- |
| 索引预算（修复后） | 40 条 / 单条描述 100 字符 / 4000 字符；单条 `description` 的存储上限仍为 1024 字符 | [pet-skill-contract.ts](../../../src/skills/pet-skill-contract.ts) `PET_SKILL_LIMITS`、[constants.rs](../../../src-tauri/src/commands/skills/constants.rs) |
| 索引预算（修复前） | 8 条 / 4000 字符，单条描述无独立上限 | 同上（提交 `00eeec82` 之前的值） |
| 截断顺序 | 遍历顺序取前 N，无排序 | [pet-skill-chat-assembly.ts](../../../src/skills/pet-skill-chat-assembly.ts)、[skills.rs](../../../src-tauri/src/commands/skills.rs) `build_chat_snapshot` |
| 发现规模 | 本机 `~/.agents/skills/` 39 条 ready，全部被 `externalDiscovery` 发现 | 本机 `skills/registry.json` 的 `discovery.globalRows` |
| 实际注入（修复前） | 2026-10-22 真实请求 `request-assembled`：system prompt 5,725 字符，其中 SKILL INDEX 2,361 字符 / 8 条（2 builtin + 6 global） | 本机 `diagnostics/chat` 快照 |
| 实际注入（修复后，装配实测） | 同一份 41 行真实注册表数据装配出 34 条 / 3,923 字符；段总长 4,315 字符（含首尾表头两行） | 见「证据与回执」的实测方法 |
| 请求规模对照 | 同请求用户消息 2 字符 | 同上 |

上述数值只记录机制与规模，不保存私人 Skill 正文、个人路径清单或聊天内容。

机制演进（均为既有事实，本任务不推翻）：

| 时间 | 提交 / 任务 | 变化 |
| --- | --- | --- |
| 2026-09-27 | ZP-2026-0081 | 建立机制；三种调用状态；外部源默认关闭；只有 `auto` 进路由上下文 |
| 2026-10-07 | `8e5a2ec3` | 按维护者反馈改为批量入口，外部源开启后 `global:*` 默认进入自动路由 |
| 2026-10-08 | `6f26328e` | 移除 per-skill invocation 状态，设置页只保留总开关 |
| 2026-10-07 / 10-10 | ZP-2026-0110 / 0117 | 增加内置 `zpet-guide`、`skills_load`、`skills_read_reference`；收敛为两个内置入口 |

## 决策依据（行业机制对照）

以下为 2026-10-23 调研核对内容，区分规范事实与推断。外部页面为滚动文档，未固定版本。

| 项目 | 元数据是否常驻 | 预算控制 | 显式调用 |
| --- | --- | --- | --- |
| 本仓库 | 是，≤8 条 / 4000 字符 | 条数 + 字符硬顶，顺序截断 | `$name` + `skills_load` |
| [Agent Skills 规范](https://agentskills.io/specification) | 推荐常驻（name + description，约 100 token/条） | 无硬上限，靠作者约束 | 无统一语法 |
| [Claude Code](https://code.claude.com/docs/en/skills) | 全部常驻 | 单条描述截断 1536 字符，**无条数上限** | `/name` |
| [Codex](https://github.com/openai/codex) | 是 | 未见公开硬上限 | `$SkillName` 或自然语言，与用户点名即触发 |
| [Cursor](https://cursor.com/docs/skills) | 是 | `paths` glob 按当前上下文**动态裁剪** | `/name`、`@name` |
| [OpenCode](https://opencode.ai/docs/skills/) | 清单放在工具描述内 | `autoinvoke:false` 可移出清单 | `/name` |
| [SillyTavern World Info](https://docs.sillytavern.app/usage/core-concepts/worldinfo/) | **完全不常驻**（宿主侧关键词扫描） | Scan Depth + token budget + sticky/cooldown/delay | 无 |

判断（规范事实与推断分开）：

1. 「元数据常驻 + 正文按需」是当前主流，即 Anthropic 的 progressive disclosure 三级模型（**规范事实**）。本仓库方向正确，不需要推翻。
2. 本仓库 8 条 / 4000 字符**比主流更省**，不属于「过重」；Claude Code 无条数上限且已有重复注入上万 token 的社区反馈（**规范事实 + 推断：按规范约 100 token/条换算，8 条 ≈ 800–1000 token**）。
3. 真正偏离行业的是**静默顺序截断**：主流靠描述质量约束与作用域裁剪（Cursor `paths`、Claude Code 单条截断）而非条数硬顶（**推断**）。
4. `$name` 显式调用与模型自主加载并存是标准做法，Codex 的触发规则与本仓库基本一致（**规范事实**）。

来源：[Agent Skills 规范](https://agentskills.io/specification)、[Anthropic Agent Skills 工程博客](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills)、[Claude Code Skills](https://code.claude.com/docs/en/skills)、[Codex skills 源码](https://github.com/openai/codex)、[OpenCode](https://opencode.ai/docs/skills/)、[Cursor](https://cursor.com/docs/skills)、[SillyTavern World Info](https://docs.sillytavern.app/usage/core-concepts/worldinfo/)。

## 已选方案（2026-10-23 维护者确认）

采用方案 A：**不提高 `metadataMaxChars`，通过压缩单条索引描述把更多 Skill 纳入既有 4000 字符预算**。行业证据支持「提高条数、压缩单条描述」而非砍条数。

未选方案在此保留记录：B（按优先级 / 相关性排序替代顺序截断，需新排序依据与可能的新持久化状态）、C（少量常驻 + 其余依赖 `skills_list`，触发率下降）、D（仅调大条数上限，常驻字符线性增长）。

### 参数（2026-10-23 实现时按实测修订）

| 参数 | 修复前 | 实现值 | 说明 |
| --- | --- | --- | --- |
| `metadataMaxChars` | 4000 | **4000（不变）** | 不增加每轮常驻字符预算 |
| `metadataMaxSkills` | 8 | **40** | 只作迭代上界；实测下字符预算是唯一约束，条数上限不生效 |
| 索引内单条描述上限 | 无（只受剩余预算约束） | **新增 100 字符** | 与 `descriptionMaxLength: 1024` 分离；后者是 Skill 元数据自身的存储上限，不变 |
| `CHAT_SNAPSHOT_MAX_SKILLS` | 16 | **48** | Rust 侧发送边界快照上限必须 ≥ 索引可容纳条数，否则索引仍被上游截断 |

实现前记录的参数是 120 字符 / 32 条。按真实本机数据装配后，120 字符只覆盖 30 条，`server-ops`（第 34 行）仍在索引外，与本任务验收标准的覆盖口径冲突；单条描述再压 20 字符后首句语义仍然完整（例如 `nas` 保到 “Use for any request involving the NAS,”），因此取 100 字符，并同步把条数上限提到 40 使字符预算继续单独生效。

### 测算依据（实现前，基于 39 条 ready Skill 的描述长度分布）

最短 1 / 中位 273 / 均值 285 / 最长 845 字符。原测算表按「条数上限不生效」模拟，未计入 `metadataMaxSkills`：

| 单条描述上限 | 覆盖条数 | 预算占用 | 覆盖到的最后一条 |
| --- | --- | --- | --- |
| 300 | 16 | 3802 / 4000 | dlsite-search |
| 200 | 20 | 3815 / 4000 | hacg-magnet-search |
| 150 | 25 | 3950 / 4000 | nas |
| 120 | 30 | 3954 / 4000 | qzq-mail-api |
| 100 | 34 | 3957 / 4000 | server-ops |
| 80 | 40（全部） | 3920 / 4000 | zpet-personal-ops |

实测复核（含 2 条 builtin，共 41 行）确认 120 / 100 两行的覆盖条数与上表一致，但实现值取 100 而不是 120，理由见上。

### 已知局限（本方案不解决）

- 截断依据仍是来源顺序（字母序），不是相关性。100 字符 / 40 条下覆盖 34 条；本机规模再增长约 1 条即开始挤出尾部，届时需重新评估方案 B。
- 描述压缩可能造成「该触发时不触发」，只能在真实模型中观察，自动化测试不能替代该判断。

## 计划分步交付

1. **契约与常量**：`PET_SKILL_LIMITS` 新增索引描述上限并提高条数上限；`constants.rs` 同步 `CHAT_SNAPSHOT_MAX_SKILLS`；更新 contracts 冻结项与跨语言一致性测试。
2. **装配**：`assemblePetSkillMetadataSection` 应用单条上限（取「单条上限」与「剩余预算」的较小值），保持既有跳过与截断语义不变。
3. **测试**：覆盖条数、截断位置、空描述、超长描述、非 ready 跳过；断言日常类 Skill 在真实规模样本下进入索引。
4. **实测核对**：应用内发起一次真实请求，从 `request-assembled` 快照核对 SKILL INDEX 的条数与字符数，与本文测算对照。
5. **文档回填**：同步 companion-assistant-workspace 与桌宠助理产品说明中的预算描述。

交付结果：1、2、3、5 按计划完成。第 4 步改用同等方式核对——本轮无法驱动桌面 GUI 发起真实模型请求，改为把本机 `registry.json` 的 41 行真实数据喂给改动前后的真实装配代码（bundle 后执行同一函数）直接对账，方法、数值与观察局限见「证据与回执」。

contracts 冻结项无需改动：`contracts/skill-frontmatter-parity.v1.json` 冻结的是 frontmatter 解析子集与 1024 字符的元数据存储上限，本次只增加 WebView 侧的索引显示预算，未改解析与存储契约；TS/Rust 两侧预算常量的对应关系由本文与两个常量文件头注释维护。

## 验收标准

- [x] 在 ≥39 条 ready 外部 Skill 的规模下，`nas`、`magnet-debrid`、`jmcomic-download`、`server-ops`、`qzq-mail-api` 等日常与运维类 Skill 进入 SKILL INDEX；以装配测试断言名称存在，不以人工观察代替。测试：`src/skills/pet-skill-chat-assembly.test.ts` 的 39 条样本用例断言五个名称全部出现；本机真实数据的实测结果为同一结论。
- [x] `metadataMaxChars` 保持 4000；实测记录 SKILL INDEX 段（含表头）的总字符增量，不因本改动突破既有预算量级。实测：索引行占用 3,923 / 4,000 字符（改动前 1,993），段总长 4,315 字符（改动前 2,359），即每轮常驻增加约 1,956 字符。
- [x] 索引内单条描述按新上限截断；`descriptionMaxLength: 1024`（Skill 元数据存储上限）不因此改变。测试覆盖超长描述截断到 100 字符，并断言 1024 仍大于索引预算。
- [x] Skill 正文仍按需加载；不因索引扩大而每轮注入正文。装配测试断言 system prompt 不含正文哨兵；`assemblePetSkillInvocationSection` 与 `skills_load` 路径未改动。
- [x] TS / Rust 两侧预算常量与 [contracts](../../../contracts/) 冻结项一致；跨语言一致性测试同步更新。`PET_SKILL_LIMITS.metadataMaxSkills/metadataDescriptionMaxChars` 与 `constants.rs` 的值、注释相互对应；contracts 无需变更（理由见上）。
- [x] 装配与截断行为有确定性测试覆盖：超预算截断、空描述、超长描述、非 ready 条目跳过、条数上限高于可容纳数时的行为。TS：`pet-skill-chat-assembly.test.ts` 新增 4 个用例；Rust：`chat_snapshot_skips_non_ready_rows_and_stays_within_the_row_cap` 覆盖非 ready 跳过与行数上限。
- [x] 关闭外部源、来源未就绪、导入移除等既有隔离行为不回归。`cargo test --lib skills` 47 passed / 1 ignored，`npm test` 365 文件 4,862 passed / 1 skipped。
- [x] `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- [x] 记录真实模型下日常类 Skill 触发情况的观察范围与局限，不把自动化结果当作真实模型验收。本轮只对账「哪些 Skill 进入索引」这一确定性事实；触发质量（该触发时是否触发）没有观察，见「证据与回执」。

## 非目标、风险与回滚

非目标：

- 不恢复 per-skill `off` / `explicit` / `auto` 三态（`6f26328e` 已按维护者反馈移除，不重开该决定）。
- 不关闭或削减外部来源发现；Skill 是能力基础设施，本任务修的是名额分配而非发现范围。
- 不引入向量检索、嵌入或语义排序；除非评测证明词法/规则方式确有不足。
- 不改动 Skill 正文加载路径、权限边界与「Skill 文本不参与权限决策」的既有契约。
- 不调整 persona、lore 召回或历史投影预算。

风险：

- 扩大索引即增加每轮常驻字符，须与「不给桌宠上下文加压」同时权衡，并给出实测增量。
- 若方案 B 引入使用频率或用户优先级，会新增持久化状态、跨语言契约与隐私面，需单独论证。
- 描述压缩可能损失模型判断相关性所需语义，表现为该触发时不触发；需要可观察的回归手段。

回滚：常量与装配策略改动可独立回滚；若引入新排序状态，回滚需清理该状态，不删除 Skill 数据、导入记录或用户会话。

## 证据与回执

- 机制事实与预算：[pet-skill-contract.ts](../../../src/skills/pet-skill-contract.ts)、[pet-skill-chat-assembly.ts](../../../src/skills/pet-skill-chat-assembly.ts)、[skills.rs](../../../src-tauri/src/commands/skills.rs)、[constants.rs](../../../src-tauri/src/commands/skills/constants.rs)。
- 演进依据：[ZP-2026-0081](../done/ZP-2026-0081-companion-skill-discovery-and-native-import.md)（产品边界与三态）、[ZP-2026-0110](../done/ZP-2026-0110-project-guide-and-on-demand-skill-loading.md)（按需加载与规范对齐）、[ZP-2026-0117](../done/ZP-2026-0117-skill-routing-and-reference-loading.md)（两层 entry/reference）、[2026-10-07 record](../../records/2026/2026-10/2026-10-07.md)（批量入口的维护者反馈）。
- 实测规模：本机 `diagnostics/chat` 的 `request-assembled` 快照（2026-10-22，system prompt 5,725 字符 / SKILL INDEX 2,361 字符）与 `skills/registry.json`（39 条 ready）。原始材料为本机诊断数据，不入 Git；本文只记录机制与计数。
- 实测方法（本轮实测，可重复）：用 `esbuild` 分别把改动前（`git show HEAD:src/skills/pet-skill-chat-assembly.ts` + 同提交的 contract）与改动后的装配模块打包成 ESM，再把本机 `skills/registry.json` 的 39 条 ready global 行与 `src-tauri/resources/skills` 的 2 条 builtin 行按 `assemble_snapshot` 的来源顺序拼成 41 行快照，对两个 bundle 调用同一个 `assemblePetSkillMetadataSection` 并比较。脚本与中间产物只在 `/tmp`，不入 Git。
- 实测结果：改动前 8 条 / 1,993 字符，最后一条为 `ai-video-shot-production`，日常与运维类一条未进；改动后 34 条 / 3,923 字符，最后一条为 `server-ops`，`nas`、`magnet-debrid`、`jmcomic-download`、`server-ops`、`qzq-mail-api` 全部进入；段总长 4,315 字符（含首尾表头两行，表头不随条目数变化）。参数扫描同时确认 120 字符只覆盖 30 条（第 34 行 `server-ops` 落空），这是实现值取 100 字符的依据。
- 观察范围与局限：本轮观察的是「哪些 Skill 出现在索引里」这一确定性装配结果，没有发起真实模型请求，因此**没有**观察压缩后描述是否影响模型的触发判断（该问题只能在真实聊天中回归）；`server-ops` 之后的 7 条仍在索引外，索引顺序仍是来源（字母）顺序，规模继续增长会再次挤出尾部。本轮无原始 GUI 证据，上述数字可用同一方法在本机复现。
- 行业对照的完整出处见上文「决策依据」小节；未直读 Anthropic API 侧平台文档，相关判断已标注为推断。

## 收尾记录（2026-10-23）

改动：

- `PET_SKILL_LIMITS`：`metadataMaxSkills` 8 → 40，新增 `metadataDescriptionMaxChars: 100`，`chatSnapshotMaxSkills` 16 → 48；`metadataMaxChars`（4000）与 `descriptionMaxLength`（1024）不变。
- `assemblePetSkillMetadataSection` 每行描述取「单条上限」与「剩余预算」的较小值；条数上限、超预算截断与跳过语义不变。
- `constants.rs` 的 `CHAT_SNAPSHOT_MAX_SKILLS` 同步为 48。
- 测试：TS 新增超长描述截断、空描述、39 条真实规模样本、字符预算优先四个用例；Rust 新增 `chat_snapshot_skips_non_ready_rows_and_stays_within_the_row_cap`。
- 文档回填：`companion-assistant-workspace.done.md` 的索引预算段与 `桌宠助理产品说明.md` 的「按需加载」条目。

### 验收证据

- `npm test`：365 文件 / 4,862 passed / 1 skipped。
- 当时的 `cargo test --lib skills` 为 47 passed / 1 ignored，忽略项依赖真实外部目录。当前可用 `cargo test --manifest-path src-tauri/Cargo.toml --lib external_skill_directory_import_and_discovery` 用临时 fixture 重跑。
- `npm run build`、`npm run docs:check`、`git diff --check` 通过。
- 真实数据实测方法与数值见「证据与回执」：改动前 8 条 / 1,993 字符 → 改动后 34 条 / 3,923 字符，五个日常与运维类 Skill 全部进入索引。
- 观察局限：本轮不驱动桌面应用，真实模型下的触发判断没有观察；GUI 原始证据不可提供，上述数字可在本机用同一方法复现。

### 参数偏差

实现值（100 字符 / 40 条）与实现前记录的 120 / 32 不同，依据与回退路径见「当前交接摘要」：回到 120 / 32 只需改 `PET_SKILL_LIMITS` 两个值并同步本文与两处文档，不涉及装配逻辑。
