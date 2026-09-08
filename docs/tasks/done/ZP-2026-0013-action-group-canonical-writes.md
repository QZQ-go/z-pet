ID: ZP-2026-0013
Kind: maintenance
Title: 动作组 V2 写入与投影收敛
Created: 2026-09-08
Updated: 2026-09-08
Scope: action-group-state
Related: docs/architecture/runtime/pet-action-group-contract.done.md

# 动作组 V2 写入与投影收敛

## 目标与验收

- 一个动作组包含一个素材池；多个图片表现不展开为多个调度节点。
- V2 存在时是动作身份、行为和素材的事实源；旧编辑字段通过兼容更新边界写入 V2，再生成消费投影。
- 直接保存 V2、编辑单个动作、新增与删除、素材增删启停和封面设置不会被旧字段覆盖，也不会丢失其他组和素材 metadata。
- 旧 preferences、单图素材和 v1 包继续可读；本次不变更随机策略或公开包格式。
- 完成 npm test、npm run build、npm run docs:check、npm run check:submodules。

## 风险与回滚

用户在当前分支授权实现。兼容字段仍保留，避免临合并分支同时升级公开包版本；重点验证默认套组补全、用户组身份、空素材和套组切换。回滚通过撤销本任务代码提交完成，不迁移图片文件。

## 验收证据

- 新增 `src/suite/pet-action-group-updates.ts` 统一兼容编辑命令到 V2 的更新，以及 V2 到旧消费字段的投影。读取、直接保存、新建动作和素材编辑不再以整份旧字段覆盖 V2。
- 修复跨套组首次保存使用错误转换基准、用户单图误继承系统素材、图库重复引用，以及禁用 / 空素材池回退到旧默认图的问题。idle fallback 和仅有 URL 的旧素材保留原有兼容路径。
- 回归覆盖 V2 与旧字段冲突、无关设置保存、重载、损坏的旧冗余字段、素材身份及 metadata、新增动作和运行时禁用 / 空池；既有 UI、导入导出和套组切换测试全量通过。
- `npm test -- --reporter=dot`：197 个测试文件，1,899 个测试通过。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- 本次无布局或 CSS 改动；前端行为使用既有 DOM 集成测试验证，未执行浏览器视觉检查。未变更公开包版本或运行时随机算法。
