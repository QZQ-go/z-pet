ID: ZP-2026-0124
Kind: maintenance
Title: 退役停顿歪头弹出并收敛表情默认模板
Owner: qzq
Created: 2026-10-17
Updated: 2026-10-17
Scope: action-template-catalog, runtime-action-selection
Source: 维护者确认大哭、困倦和疑惑的模板收敛方案
Related: ZP-2026-0123, ZP-2026-0103, ZP-2026-0104

# 退役停顿歪头弹出并收敛表情默认模板

## 当前交接摘要

维护者已确认直接退役 `expression-crying-pop` /「停顿歪头弹出」，不保留 alias、自动迁移或兼容副本。三个原默认绑定改为：大哭 `smug-tilt` /「轻轻歪头」、困倦 `sleepy-float` /「昏昏漂浮」、疑惑 `smug-tilt` /「轻轻歪头」。

## 目标与边界

- 删除内置模板定义、runtime 注册和 registry fixture 中的 `expression-crying-pop`。
- 更新三个状态的默认模板选择，保留大哭、困倦和疑惑动作组及其素材、触发、停留和回落配置。
- 旧配置中的 `expression-crying-pop` 保留为不可用显式引用；不 alias、不自动替换、不生成历史兼容模板。
- 保留全局 `freeze-then-release` effect preset，其他有效模板继续使用它。
- 同步动作模板库、动作编辑器、runtime、架构 / 产品事实和测试。

## 验收标准

- [x] 模板库不再展示「停顿歪头弹出」，runtime 注册模板从 10 项降为 9 项。
- [x] 大哭默认使用 `smug-tilt`，困倦默认使用 `sleepy-float`，疑惑默认使用 `smug-tilt`。
- [x] 显式旧 ID 适配失败并显示为不可用引用，不影响动作组其他字段。
- [x] `npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check` 通过。
- [x] WebView 模板库在 1100×760、820×620、560×420 下无横向溢出，旧模板名称不再出现。

## 非目标、风险与回滚

- 非目标：删除大哭图片素材或 `freeze-then-release` 基础 effect preset；调整其他模板运动曲线；建立旧 ID 兼容层。
- 已接受风险：旧套组显式选择该模板的动作失去原单次停顿歪头表现，需要用户重新选择有效模板；动作组及其他配置保留。
- 回滚通过恢复内置定义、注册和三个默认映射；不清理用户期间手动改选的配置。

## 证据与回执

- 核心实现：`expression-crying-pop` 已从内置定义、runtime 注册、元数据和 registry fixture 移除；大哭与疑惑默认改为 `smug-tilt`，困倦默认改为 `sleepy-float`。动作组素材、触发、停留和回落字段保持不变。
- 失效边界：旧显式 ID 不做 alias、自动替换或兼容副本生成；查询返回不可用引用，动作组仍保留并可重新选择有效模板。
- 全量回归：`npm test` 通过，339 个测试文件、4306 个测试通过、1 个既有跳过项。
- 构建与文档：`npm run build`、`npm run docs:check`、`git diff --check` 均通过。
- WebView：入口 `http://127.0.0.1:1420/?view=console&section=action-templates`，DPR 1；在 `1100x760`、`820x620`、`560x420` 三种尺寸下，页面与文档横向 overflow 均为 0。当前动作组默认显示大哭「轻轻歪头」、困倦「昏昏漂浮」、疑惑「轻轻歪头」，模板库为 9 个 runtime 模板且不含「停顿歪头弹出」。Ego Lite 的截图接口超时，未保留截图文件；DOM、可访问性树和运行时属性已完成核验。

## 实施状态

- 已完成实现、回归、事实文档同步和任务验收；本任务随本次收尾移入 `done/` 并刷新任务索引。
- 截图接口超时只影响临时视觉文件，不影响 DOM、运行时和布局证据；不恢复已退役模板的兼容层。
