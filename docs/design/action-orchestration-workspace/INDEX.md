# 动作编排工作区索引

本页是 ComfyUI 式桌宠动作编排 UI 的设计入口。它只汇总当前有效结论和文档状态；实现进度与视觉 QA 记录继续放在 active development 路线中。

## 当前基线

- 工作区默认静止，不自动轮播线路或阶段。
- 一条可执行线路代表一次明确的触发事件，不只是节点之间的装饰连接。
- 点击线路触发该线路对应的单次链路，并显示触发、动作、回落反馈。
- 单次链路回落完成后恢复静止，不自动切换到下一条线路。
- 点击动作节点只选择 / 检查对象并同步 inspector，不触发链路。
- 选中态和执行态是两个独立维度，必须使用不同视觉反馈。
- 编辑器内常驻一个隔离 runtime 预览，节点仅展示静态状态或封面。
- 试演使用真实翻牌、动作生命周期和时长；重触发先回落，再执行最新目标。

这些规则的完整约束见 [interaction-model.md](./interaction-model.md)，决策依据见 [0001](./decisions/0001-edge-triggered-execution.md) 与 [0002](./decisions/0002-single-runtime-preview.md)。当前 standalone demo 已按该基线实现，代码与阶段性路线以 [开发路线](../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md) 为准。

## 文档地图

| 文档 | 状态 | 用途 |
| --- | --- | --- |
| [README.md](./README.md) | active | 目录职责、事实层级、阅读顺序和维护触发 |
| [interaction-model.md](./interaction-model.md) | active | 工作区对象、默认状态、输入与反馈契约 |
| [decisions/README.md](./decisions/README.md) | active | 决策日志索引与格式约定 |
| [decisions/0001-edge-triggered-execution.md](./decisions/0001-edge-triggered-execution.md) | accepted | 线路点击触发、节点点击选择、默认静止 |
| [decisions/0002-single-runtime-preview.md](./decisions/0002-single-runtime-preview.md) | accepted | 单一 runtime 预览、真实阶段、重触发与停止 |

## 开放问题

- 正式接入可编辑草稿时，运行中修改素材或参数如何作用于下一次试演。
- 未绑定线路是否只保留禁用视觉，还是允许点击后进入绑定编辑。
- 键盘操作中如何在密集线路间建立稳定、可理解的焦点顺序。
- 正式控制台迁移后，线路级详情是否需要独立 inspector，还是继续由目标动作节点 inspector 承接。（2026-09-05：控制台「动作总览」已按目标动作节点 inspector 承接落地只读版本；评审结论形成前不作为最终定案。）

开放问题在没有评审结论前不应被实现细节默认定案。形成稳定结论后，应新增 decision 并同步更新 [interaction-model.md](./interaction-model.md)。
