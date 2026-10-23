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

已完成：问题定位、实测证据、机制演进追溯、行业机制对照、**方案 A 参数测算与选择**。
下一步：按「计划分步交付」实现。实现前重读 [ZP-2026-0081](../done/ZP-2026-0081-companion-skill-discovery-and-native-import.md) 与 [ZP-2026-0117](../done/ZP-2026-0117-skill-routing-and-reference-loading.md) 的既有边界。

本任务不承诺「索引越大越好」。已选方案**不提高** `metadataMaxChars`，扩容只来自压缩单条描述。

## 问题陈述

当前每轮 system prompt 的 Skill 索引由两条硬上限约束：`metadataMaxSkills: 8` 与 `metadataMaxChars: 4000`。装配时按来源顺序取前 N 条，**没有任何相关性、使用频率或用户优先级排序**：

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
| 索引预算 | 8 条 / 4000 字符；单条 description 上限 1024 字符 | [pet-skill-contract.ts](../../../src/skills/pet-skill-contract.ts) `PET_SKILL_LIMITS`、[constants.rs](../../../src-tauri/src/commands/skills/constants.rs) |
| 截断顺序 | 遍历顺序取前 N，无排序 | [pet-skill-chat-assembly.ts](../../../src/skills/pet-skill-chat-assembly.ts)、[skills.rs](../../../src-tauri/src/commands/skills.rs) `build_chat_snapshot` |
| 发现规模 | 本机 `~/.agents/skills/` 39 条 ready，全部被 `externalDiscovery` 发现 | 本机 `skills/registry.json` 的 `discovery.globalRows` |
| 实际注入 | 2026-10-22 真实请求 `request-assembled`：system prompt 5,725 字符，其中 SKILL INDEX 2,361 字符 / 8 条（2 builtin + 6 global） | 本机 `diagnostics/chat` 快照 |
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

### 参数

| 参数 | 现值 | 目标值 | 说明 |
| --- | --- | --- | --- |
| `metadataMaxChars` | 4000 | **4000（不变）** | 不增加每轮常驻字符预算 |
| `metadataMaxSkills` | 8 | **32** | 提高到超过当前可容纳数量，使字符预算成为唯一约束 |
| 索引内单条描述上限 | 无（只受剩余预算约束） | **新增 120 字符** | 与 `descriptionMaxLength: 1024` 分离；后者是 Skill 元数据自身的存储上限，不变 |
| `CHAT_SNAPSHOT_MAX_SKILLS` | 16 | **48** | Rust 侧发送边界快照上限必须 ≥ 索引可容纳条数，否则索引仍被上游截断 |

### 测算依据

按 39 条 ready Skill 的真实描述长度分布（最短 1 / 中位 273 / 均值 285 / 最长 845 字符）模拟现有装配逻辑：

| 单条描述上限 | 覆盖条数 | 预算占用 | 覆盖到的最后一条 |
| --- | --- | --- | --- |
| 300 | 16 | 3802 / 4000 | dlsite-search |
| 200 | 20 | 3815 / 4000 | hacg-magnet-search |
| 150 | 25 | 3950 / 4000 | nas |
| **120** | **30** | **3954 / 4000** | **qzq-mail-api** |
| 100 | 34 | 3957 / 4000 | server-ops |
| 80 | 40（全部） | 3920 / 4000 | zpet-personal-ops |

选定 120 字符：覆盖 30 条，把 `nas`、`magnet-debrid`、`jmcomic-download`、`server-ops`、`qzq-mail-api` 等日常与运维类纳入模型视野，同时保留足以判断相关性的语义（多数 Skill 的核心用途在首句内表述完毕）。继续压低到 80–100 字符虽可覆盖更多，但会明显削弱触发判断依据。

### 已知局限（本方案不解决）

- 截断依据仍是来源顺序（字母序），不是相关性。120 字符下覆盖 30 条；若 ready Skill 继续增长到约 35 条以上，靠后者会再次被挤出，届时需重新评估方案 B。
- 描述压缩可能造成「该触发时不触发」，只能在真实模型中观察，自动化测试不能替代该判断。

## 计划分步交付

1. **契约与常量**：`PET_SKILL_LIMITS` 新增索引描述上限并提高条数上限；`constants.rs` 同步 `CHAT_SNAPSHOT_MAX_SKILLS`；更新 contracts 冻结项与跨语言一致性测试。
2. **装配**：`assemblePetSkillMetadataSection` 应用单条上限（取「单条上限」与「剩余预算」的较小值），保持既有跳过与截断语义不变。
3. **测试**：覆盖条数、截断位置、空描述、超长描述、非 ready 跳过；断言日常类 Skill 在真实规模样本下进入索引。
4. **实测核对**：应用内发起一次真实请求，从 `request-assembled` 快照核对 SKILL INDEX 的条数与字符数，与本文测算对照。
5. **文档回填**：同步 companion-assistant-workspace 与桌宠助理产品说明中的预算描述。

## 验收标准

- [ ] 在 ≥39 条 ready 外部 Skill 的规模下，`nas`、`magnet-debrid`、`jmcomic-download`、`server-ops`、`qzq-mail-api` 等日常与运维类 Skill 进入 SKILL INDEX；以装配测试断言名称存在，不以人工观察代替。
- [ ] `metadataMaxChars` 保持 4000；实测记录 SKILL INDEX 段（含表头）的总字符增量，不因本改动突破既有预算量级。
- [ ] 索引内单条描述按新上限截断；`descriptionMaxLength: 1024`（Skill 元数据存储上限）不因此改变。
- [ ] Skill 正文仍按需加载；不因索引扩大而每轮注入正文。
- [ ] TS / Rust 两侧预算常量与 [contracts](../../../contracts/) 冻结项一致；跨语言一致性测试同步更新。
- [ ] 装配与截断行为有确定性测试覆盖：超预算截断、空描述、超长描述、非 ready 条目跳过、条数上限高于可容纳数时的行为。
- [ ] 关闭外部源、来源未就绪、导入移除等既有隔离行为不回归。
- [ ] `npm test`、`npm run build`、`npm run docs:check`、`git diff --check` 通过。
- [ ] 记录真实模型下日常类 Skill 触发情况的观察范围与局限，不把自动化结果当作真实模型验收。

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
- 行业对照的完整出处见上文「决策依据」小节；未直读 Anthropic API 侧平台文档，相关判断已标注为推断。
