# 角色动作计划

Hatch 的 `z-pet-action-plan` version 1 把角色表演与运行槽位分开。先设计实际要生成的图，再提交结构化计划；它不是 persona/lore sidecar，也不是运行时任意工具权限。

## 输入与身份

本地 `zpet-hatch prepare --action-plan /path/to/plan.json` 读取计划文件，应用 `pet_hatch_start` 使用 `actionPlan` 对象。两端共享 `z-pet-action-plan` version 1。应用要求 JSON 最大 48 KiB，最多 64 组、32 条非 scheduler 路由和 128 个素材。每组至少一个素材，组内素材数受全计划预算约束，静息素材也计入总数。共用同一时长、返回目标和触发方式的 19 张自由活动表情可归入同一个动作组，每张图使用自己的 material ID 和 prompt。未计划时使用只含 idle 的 `neutral-minimal`，旧人形套餐只供本地 `--profile xiaoz-human` 显式选择。

- `groups` 必须有且仅有一个 `idle` 组，idle 至少有一个 required 素材；其他组按角色需要声明。组与素材 ID 为 1–80 个 ASCII 安全字符，改名或排序不能改变 ID。
- `display.name/description` 分别最多 240 / 2000 字节，保存作者语义；行为类别 `behavior.stateGroupId` 与 `visual.slotRef` 使用现有协议值。自由活动两处均为 `free-activity`，不同表演靠组 ID 和各自素材区分。slot 必须匹配家族，例如 `user-feedback` 只能选三个 feedback slot，`expression` 只能选表情 slot。
- `visual.materials` 为每组声明一个或多个稳定 material ID、可选 `promptTitle` 和必填具体 `prompt`（最多 4000 字节），以及可选 `required`（默认 true）。图像内容由 prompt 和参考图决定，组名不能替代 prompt。
- `behavior` 声明已支持的模板 `motion.selectedAppliedActionId`、固定 `duration` 和 `returnTarget`（idle / previous）；不要发明模板名或把动作文本填入模板 ID。
- `behavior.trigger.triggerRef` 可空或指向现行触发 token；可选 `routes` 使用已声明组的 single/pool 选择。`scheduler.free-activity` 由 `interactionProfile.freeActivity` 推导，不在此重复声明。
- 未知字段、重复 ID、超限值、错误 slot 家族和悬空路由均会被拒绝。模板 ID 需属于目标宿主可用目录。

下面是四足猫的计划示例。示例只演示已选动作，不要求所有角色沿用它；实际 prompt 应包含本轮画风、构图和一致性要求。

```json
{
  "format": "z-pet-action-plan",
  "version": 1,
  "groups": [
    {
      "id": "idle-cat",
      "display": {"name": "自然静息", "description": "放松坐卧"},
      "behavior": {
        "stateGroupId": "idle",
        "motion": {"selectedAppliedActionId": null},
        "duration": {"type": "fixed", "durationMs": 5000},
        "returnTarget": {"type": "idle"}
      },
      "visual": {
        "slotRef": "idle",
        "materials": [{"id": "idle-image", "promptTitle": "自然静息", "prompt": "参考图中的四足猫自然坐卧，全身入画，四肢结构保持猫科特征。", "required": true}]
      }
    },
    {
      "id": "grooming",
      "display": {"name": "整理毛发", "description": "舔舐前爪后整理脸颊"},
      "behavior": {
        "stateGroupId": "free-activity",
        "motion": {"selectedAppliedActionId": "soft-breath"},
        "duration": {"type": "fixed", "durationMs": 4200},
        "returnTarget": {"type": "idle"}
      },
      "visual": {
        "slotRef": "free-activity",
        "materials": [{"id": "grooming-image", "promptTitle": "整理毛发", "prompt": "同一只四足猫坐在地面，低头舔舐抬起的一只前爪，全身入画。", "required": true}]
      }
    },
    {
      "id": "stretching",
      "display": {"name": "伸懒腰", "description": "前爪前伸，身体舒展"},
      "behavior": {
        "stateGroupId": "free-activity",
        "motion": {"selectedAppliedActionId": null},
        "duration": {"type": "fixed", "durationMs": 3600},
        "returnTarget": {"type": "idle"}
      },
      "visual": {
        "slotRef": "free-activity",
        "materials": [{"id": "stretching-image", "promptTitle": "伸懒腰", "prompt": "同一只四足猫前爪贴地向前伸展，臀部抬高，舒展身体，尾巴自然弯曲，全身入画。", "required": true}]
      }
    }
  ],
  "routes": []
}
```

`interactionProfile.freeActivity` 省略时选择这两组；设为 `["grooming"]` 只绑定理毛，`[]` 明确关闭空闲池。引用未知 ID、重复 ID 或非自由活动组应被拒绝。关闭路由仍会生成计划中的素材；不需要某姿态时同时调整计划，不能只改 profile。

## 核对生成与构包

`prepare` 不消耗生成额度。生成前核对组数、每组 material 对应的 jobs、required 集合和实际 prompt，确保没有被替换成旧 preset。生成后检查每个 final 素材是否表达该组动作，再检查 v3 包中 ID、display、模板、时长、素材池和 routes。技术 QA 和 canonical 通过只能证明文件及契约合法，不能证明猫正在理毛或伸懒腰。

已有透明图可用 `zpet assemble` 的 authoring-config v1。`images` 模式继续按图片键推导组；需要稳定组 ID、多素材池和显式行为配置时，使用 `assets`（asset ID → 图片路径）、`actionGroups`（组 ID、display、behavior、visual.materials）和可选 `actionRoutes`。显式组必须恰有一个 idle，所有素材都要被组引用；`interaction.freeActivity` 用已声明的自由活动组 ID 选择调度池，省略表示全部自由活动组，空数组表示关闭。Hatch 的 `actionPlan` 不可直接放进 authoring-config；assemble 不负责生图 prompt。完整性和路由最终由主应用 canonical validator 判定，字段边界见 [本地工具入口](tools-local.md#当前-v3-构包与校验)。
