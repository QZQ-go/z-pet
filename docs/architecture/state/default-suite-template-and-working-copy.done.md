# 内置小 Z 的官方资源

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-01
> 更新触发：官方立绘、默认动作绑定、默认静息动效、短片分页、公开人格或资源解析规则变化
> Verified: 2026-12-31
> Code-Anchor: src/suite/pet-system-suite-template.ts#createBuiltinPetSuite
> Code-Anchor: src/suite/pet-system-suite-clips.ts#createSystemSuiteClips

[ADR 0020](../../KB/decisions/0020-app-owned-default-xiaoz.md) 退役了默认模板工作副本。内置身份、启动刷新、写入保护和用户副本归属统一见[应用内置默认桌宠边界](./builtin-default-pet.done.md)。本文保留历史任务引用的官方资源说明。

## 立绘与动作

`createBuiltinPetSuite()` 每次生成新的 `PetSuite`。系统静图和头像使用稳定的 `system` 资产引用，动作与图库复用这些资源。`xiaoz-hover` 由 `pet-hover` 触发，复用 `feedback-shy` 槽位和三张角色素材。头部单击与连续点击各有一条回应。短片描述与多句台词按动作组、素材身份和短片 ID 绑定。[动作组契约](../runtime/pet-action-group-contract.done.md)

官方静息动效缺省为 `idleMotionStyle: "vertical"`（上下呼吸），随应用版本提供并进入导出的开放包；用户在本机对官方小 Z 的选择不写回这条记录，见[应用内置默认桌宠边界](./builtin-default-pet.done.md#运行时投影)。

当前应用提供六组 clip-only 自由活动。每组素材池只保留一份绑定短片的待机素材，不再生成备用静图、静图单句或静图描述。打瞌睡、伸懒腰与左右张望使用静息衔接，吃冰棍、玩手机和扑蝴蝶使用翻牌演出；吃冰棍和玩手机的首帧与静息图一致，运行时原面起播，片尾仍从最后一帧翻回待机。吃冰棍从待机开始，把手绕到身后抽出冰棍，咬一口后先定住约两秒，再轻轻缩肩打个小寒颤；玩手机从待机掏出手机，向右走到沙发前坐下，刷手机时晃腿。短片不可用时取消本次活动并回到静息，只有未绑定或已停用短片的素材才使用代表图、模板和普通计时。吃冰棍、玩手机和扑蝴蝶有阶段描述及对应台词。创建其他角色的静图包时，`createSystemBackedPetSuiteManifest` 移除小 Z 的动作文本和短片绑定。

六段共引用 160 页，其中吃冰棍 120 帧、玩手机 240 帧、扑蝴蝶 240 帧。系统另保留旧版吃冰棍页面，以便旧副本继续读取和导出完整 120 帧。分页以系统资产 ID 引用，和用户导入片段一样进入套组短片声明、动作素材绑定与运行时投影。用户套组保留自己声明的活动池与短片。旧引用解析和重新导出由 `pet-system-suite-template.test.ts` 覆盖。

## 公开人格

`createDefaultPetAiPersona()` 提供官方身份简介、性格、相处关系、语气和五条示例台词。头像独立使用套组头像字段。人格内容随应用资源更新，本机私人记忆由宿主管理。历史调整见[默认人格对齐](../../tasks/done/ZP-2026-0142-default-pet-persona-alignment.md)与[口头禅字段退役](../../tasks/done/ZP-2026-0143-remove-persona-catchphrases.md)。[当前人格契约](../ai/ai-pet-persona.done.md)
