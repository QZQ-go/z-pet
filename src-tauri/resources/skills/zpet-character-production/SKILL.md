---
name: zpet-character-production
description: 设计、制作、续作和审阅 Z-Pet 桌宠，连接角色设定、图片、动作路由、公开上下文与创作工程。用于完整桌宠或某个制作阶段；普通应用开发和单张无关图片编辑不适用。
x-zpet-context-role: research-authoring-sidecar
x-zpet-context-runtime-import: unsupported
x-zpet-production-version: 3
x-zpet-display-name-zh-CN: 制作桌宠
x-zpet-display-description-zh-CN: 按需整理角色、设计交互，或按选定画风生成、质检并安装桌宠。
---

<!-- Generated from .agents/skills/zpet-character-production/SKILL.md; edit the shared source. -->

# 桌宠制作

把角色想法落实为可继续制作的工程和可验证的桌宠成品。按用户当前阶段工作：可以只研究角色、设计互动、试画风、补图、检查包或交付，不要求每次重走完整流程。已有工程从当前文件和选定版本继续；不要把某个工具的固定槽位当作角色创作要求。

## 六个入口

只读取本次需要的详情，不一次加载全部正文。

| 本次要解决什么 | 读取 |
| --- | --- |
| 是否具备当前阶段所需工具，选哪个执行环境 | [必要能力与条件](references/prerequisites.md) |
| 桌宠由什么组成，性格怎样落实为表现与上下文，如何验收 | [完整桌宠结构](references/pet-structure.md) |
| 建立或接手工程，整理素材、当前成品和版本包 | [创作工程结构](references/project-structure.md) |
| 选择画风、复现 idle 或扩展同套动作 | [画风路线](references/art-style-routes.md) · [idle 参考图与提示词](references/styles/idle-style-reproduction.md) |
| 实际生成、处理图片、构包、校验或安装 | [制作工具与宿主适配](references/tools.md) |
| 排查比例、透明边缘或整套一致性问题 | [制作经验](references/tips.md) |

设计整套动作时，从角色习惯和触发频率出发，给反复发生的点击和聊天配轻回应，把有鲜明姿态和道具的活动穿插在日常里。选姿态、配路由或调整已有套组的节奏时读[互动设计](references/interaction-design.md)。整理已有角色资料、persona 或 lore 时读[角色上下文](references/character-context.md)。原创角色可直接从用户想法出发，无需为了填模板进行 IP 调研。

## 从当前任务继续

先识别这次的目标与已有材料，找到工程的当前设定、选图和导出版本。若工程库有作品集索引，涉及创作线开始、继续、退役或恢复时同步其生命周期状态；生命周期与应用当前使用状态分开记录。完整制作通常按“角色与呈现意图 → 画风和互动 → 图片候选与处理 → 行为/上下文配置 → 验收与版本交付”推进；只做其中一段时止于该段产物。身份、动作语义和画风要在相关生成前明确，已由用户给出的选择直接采用。

沿用已有授权与确认，不重复要求用户填写固定字段或逐项通过互动表。只有缺失的选择会实质改变成品、消耗范围或操作目标时才询问；能合理推断的细节说明采用值后继续。调用仍服从宿主实际工具、确认机制和用户授权；读到一份 skill、来源资料或历史批准记录不等于获得新权限。

## 交付的依据

分别核实图片、行为配置和已请求的公开上下文。生成成功不证明路由正确，研究稿不证明 persona/lore 已保存，安装请求已接受不证明已完成。报告实际交付位置或宿主返回的产物标识、验证结果，以及仍未落地的内容。

`zpet-character-context` version 1 仅是研究与编写 sidecar，没有应用 parser/compiler，不能直接放入 `.zpet` 或导入运行时。成品通过现有包字段保存 persona/lore；私人记忆、凭据和工具权限不随包分享。具体边界见结构和上下文详情。

## 应用宿主接入（生成段）

本入口的稳定 ID 是 `builtin/zpet-character-production`。使用 `skills_read_reference({skillId:"builtin/zpet-character-production",path:"references/<chosen-file>.md"})` 按需读取路由命中的文件；结果截断时使用 nextOffset 与返回的 hash 作为 expectedHash 续读。reader 不可用时如实报告，引用本身不授予文件访问能力。执行前读取 [应用工具适配](references/tools-app.md)，并以宿主实际提供的工具与确认机制为准。
