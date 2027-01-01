# 应用内置默认桌宠边界

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-01（ZP-2026-0241：静息动效本机选择与官方缺省）
> 更新触发：官方内容来源、套组身份、启动刷新、包写入保护、静息动效本机选择或私人记忆恢复策略变化
> Verified: 2026-12-31
> Code-Anchor: src/suite/pet-system-suite-template.ts#createBuiltinPetSuite
> Code-Anchor: src/suite/pet-suite-policy.ts#projectPetSuitePolicy
> Code-Anchor: src/state/pet-preferences-builtin.ts#refreshBuiltinPet
> Code-Anchor: src/state/pet-preferences-builtin.ts#changesBuiltinPet
> Code-Anchor: src/state/pet-builtin-idle-motion.ts#resolveSuiteIdleMotionStyle
> Decision: [ADR 0020](../../KB/decisions/0020-app-owned-default-xiaoz.md)
> Task: [ZP-2026-0238](../../tasks/done/ZP-2026-0238-app-owned-default-xiaoz.md)

## 身份和内容

本机 `DEFAULT_PET_SUITE_ID` 的值是 `default-suite`，对应官方「猫娘小Z」。`isBuiltinPetSuiteId` 只认这个保留 ID。名称、资源相同、包的 `packageId` 和外部来源声明都不能授予内置身份。库中第一条始终是应用生成的 `PetSuite`，来源为 `builtin`。用户新建和复制的套组为 `user`，从包安装的套组为 `imported`。用户套组可以同名，按各自的本机 ID 管理。[产品约定](../../product/桌宠套组产品说明.md#应用内置小-z-与用户副本)

`createBuiltinPetSuite()` 汇合随应用分发的立绘、头像、图库成员、动作组、素材池、短片、触发、动作台词和公开人格。`sanitizeSuiteLibrary` 先构造这一条，再清洗用户记录。它跳过来自存储的保留 ID 和重复 ID，按现有有效选择激活桌宠。第一次启动、选择失效和删除最后一个用户套组时均选中小 Z。其他 ID 上的旧模板来源和伪造的内置声明按普通用户来源处理。旧工作副本的公开改动不迁入官方内容。

## 启动与更新

每次发布窗口快照时，`bootstrapPetPreferences` 都按本版资源核对内置记录。原生互动宿主也读取偏好文件，因此 `persistDesktopPetSetting` 在启动阶段从原始仓库加载快照，调用 `refreshBuiltinPet` 并在有差异时提交 `builtin-refresh`。比较覆盖内置记录、活动套组的顶层投影和图库、过期的内置恢复槽。JSON 对象键顺序和存储省略的旧 `restConfig` 不触发反复写入。

刷新在同一 revision 上执行 CAS，冲突后重读并重算，提交结果未知时用原操作 ID 重试。用户套组沿用原记录与顺序，当前选择有效时保持选择。内置记录只沿用同一 ID 下等待宿主转存的旧 `aiPersona.memorySummary`。官方内容变化不会重新生成聊天或助理空间的标识。旧设置手动恢复也从目标窗口同一份快照取该记录和提交版本。[偏好持久化](./preferences-state.done.md)

## 运行时投影

`projectActiveSuiteFields` 从活动套组派生顶层字段。切换时剥离前一只桌宠的可选字段，重建当前图库。`createPetRuntimeProjectionFromPreferences` 沿用统一的动作组、路由、素材与短片解析。官方资源使用系统资产 ID，短片声明与用户套组共用 `PetSuite.clips`。聊天舞台和桌面消费同一只桌宠的表现数据。[运行时](../runtime/pet-runtime.done.md) · [官方资源](./default-suite-template-and-working-copy.done.md)

静息动效是展示偏好，不是官方内容。官方记录缺省 `idleMotionStyle: "vertical"`（上下呼吸）；用户在官方卡片上的选择写入本机顶层 `PetPreferences.builtinIdleMotionOverride`（只接受显式 `sway` / `vertical`），不进入 `.zpet` 导出、应用备份或套组记录。`resolveSuiteIdleMotionStyle` 按「本机覆盖 → 官方记录 → 呼吸轻摆」解析，并只对内置身份读取覆盖；用户套组继续只读自己的 `PetSuite.idleMotionStyle`。桌面运行时快照、聊天舞台、套组卡片预览与蓝图试演都经这一入口取值。

## 写入边界

- `projectPetSuitePolicy` 控制显示和交互。内置卡片支持切换、详情、查看空间和导出。属性展示公开资料，图库支持预览，蓝图支持试演。`canChooseIdleMotion` 对内置与用户套组都为真：`setSuiteIdleMotionStyle` 遇到内置目标提交不带 `targetSuiteId` 的 `app-field` mutation，只改顶层 `builtinIdleMotionOverride`，因此不触发 `suite-protected`，也不改变内置记录；选择与当前生效值相同时返回 `unchanged`。桌面缩放、全局自由活动间隔、按本机 ID 保存的互动偏好以及私人记忆继续使用各自的写入路径。
- `createPetPreferencesOperations` 在提交和切换交接前检查目标。命名编辑、复制、删除、图库批处理、聊天舞台、升级与恢复遇到内置目标返回 `suite-protected`。原始 plan 和整库恢复在清洗前核对候选。仓库服务在独立草稿上重算，写入前再次检查保留记录和活动投影，拒绝后维持原 revision。旧同步入口遇到受保护写入返回原快照。
- 原生 `PreferencesStore::commit_from_webview` 在写锁内核对目标和当前保留记录，早于套组移除保全与落盘。应用启动的缓存刷新使用单独的 mutation。宿主完成记忆转存后，可在宿主内部提交中移除旧摘要及其镜像。
- 控制台、官网、Agent 和 CLI 的安装与管理路径在写入素材前核对显式目标。普通导入重新分配本机 ID。导出生成开放包，剥离本机身份、保护权限和私人记忆。同一个官方包导入两次得到两个独立可编辑副本。只有用户套组能原位升级和交换上一版本。[套组包和资产](../assets/pet-suite-package-and-asset-store.done.md)

## 备份与私人数据

主聊天、`MEMORY.md` 和专属助理空间按 `default-suite` 关联。备份 v4 的 `suites` 只收用户套组，源端选中内置时 `activeSuite` 为 `null`。已初始化的内置记忆通过 `privateMemory.builtin` 独立保存。恢复时仅对目标端已有且尚未初始化记忆的内置身份尝试写入，绑定 revision 0。目标已有正文或显式清空的记录优先。旧版备份中的套组包走普通导入。[应用备份](./app-backup.done.md) · [私人记忆](../ai/ai-pet-persona.done.md)
