# 完整桌宠结构

制作时用“图片 + 行为与路由 + 公开上下文”检查成品，但不要把三者压进一个 prompt 或混成一种文件。简单视觉桌宠可以不带聊天上下文；用户要求完整角色表现时，应明确哪些内容已落地。

| 部分 | 当前运行包中的表达 | 审阅重点 |
| --- | --- | --- |
| 图片 | `assets/` 中 PNG/WebP，manifest 素材声明、`appearanceRefs` 与动作素材池引用；也可引用已有稳定 system 素材 | 身份、画风、透明边缘、实际文件和引用一致 |
| 行为与路由 | `suite.actionGroups`（`version: 2`）、`actionRoutes`（`version: 1`）、调度及按需使用的动作模板 | 何时触发、选哪组素材、如何播放、完成后去哪里 |
| Persona | 可选 `suite.aiPersona` | 身份、性格、关系、说话方式是否符合这只桌宠 |
| Lore | 可选 `suite.knowledgeSkill`（`schemaVersion: 1`、`kind: "lore"`） | 公共背景、来源与剧透范围；是描述资料而非指令 |

公开包顶层为 `format: "zpet"`、`version: 2`，包含 `metadata`、`suite`、`assets`。本机存储的 `actionGroupsV2` 不是公开包字段名；公开字段是 `actionGroups`。`interactionProfile` 记录有界制作约束及来源，实际行为仍以动作组和 `actionRoutes` 为准。

标准载体是包目录、`.zip` 或 `.zpet`：

```text
manifest.json
assets/                  实际引用的 PNG/WebP；只用 system 素材时可为空
thumbnails/preview.webp  可选预览
```

当前格式不容纳 `SKILL.md`、研究 sidecar、prompt、脚本或完整制作工程。桌宠可通过应用 Skill 注册表读取制作方法；这不表示制作 skill 已嵌入 `.zpet`。包内共享 persona/lore 也不等于可执行 Agent Skill。

## 从角色设定得到可运行表现

先从性格、背景与关系确定需要表现的反应，再分别编写图像描述和行为配置。点击、待机与 AI 状态的设计见 [互动设计](interaction-design.md)；已有角色的资料、适配与聊天上下文见 [角色上下文](character-context.md)。角色设定同时指导图片和聊天，不能仅在提示词里写过就认为两边已经完成。

将当前选择和工作材料保存在 [创作工程](project-structure.md)。工程可以保留未采用候选、研究证据和历史版本；运行包只装当前选定且通过现有 schema 的公开内容。

## 按实际交付验收

- **图片**：按本套组选定的画风检查比例、轮廓、上色与构图；检查小尺寸可读性、透明边缘和状态切换时的位置跳动。技术 QA 通过不代表角色或画风正确。
- **行为**：逐项比对本次设计涉及的触发、动作组、素材、选择策略与 completion/return；目标组和 asset 必须存在。禁用触发应体现在有效配置中，不用 prompt 文字代替。
- **上下文**：查看包或应用实际保存的 persona/lore 字段，核对当前编辑器支持的字段；研究稿和生成结果不能证明保存成功。未请求或未提供的上下文可缺省，不伪造背景。
- **包**：使用匹配 v2 的 parser/导入路径检查格式、资产、引用和路由；ZIP 能打开或旧 v1 CLI 校验结果不证明 v2 可安装。保持包文件名版本与 metadata.version 一致。
- **分享边界**：不带私人记忆、凭据、本机绝对路径、provider payload 或工具授权。常规导出使用可分享 persona 投影并剥离 `memorySummary`。

拿不准动作是否清楚时，可以把 idle 和活动图缩到桌宠显示尺寸并排看。人物的重心、手脚姿势，以及身体和道具接触的位置，都能帮助判断画面传达了什么。[互动设计](interaction-design.md)

仅在用户要求安装、运行验收或激活时继续相应步骤，使用 [工具适配](tools.md)。只交付图片或工程也可以是完整完成本次请求，不将安装变成所有制作的固定终点。
