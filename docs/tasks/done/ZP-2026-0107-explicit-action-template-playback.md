ID: ZP-2026-0107
Kind: bug
Priority: P1
Title: 拆分摇摆与探头模板并取消槽位隐式播放
Owner: qzq
Created: 2026-10-05
Updated: 2026-10-05
Scope: action-template-runtime-preview-preferences
Source: 维护者在大哭组复用快乐摇摆时发现运动轨迹变化，确认按视觉动作拆分模板
Related: docs/tasks/done/ZP-2026-0102-action-template-runtime-consistency.md

# 显式动作模板播放

## 当前交接摘要

已完成。`happy-sway / 快乐摇摆` 与 `peek-out / 探头显现` 分别明确循环与单次；同受旧规则影响的 `notice-pop / 注意到你` 与 `notice-loop / 轻快回应` 也分开。移除 head-pat 的隐式 once 转 loop，模板决定运动与播放方式，动作组决定触发、停留和回落，跨槽位复用不改变运动轨迹。

## 目标与验收

- `happy-sway / 快乐摇摆` 显式 loop，`peek-out / 探头显现` 显式 once。
- 默认摸头继续左右循环摇摆；新选择的 once 模板在摸头、大哭与其他非 idle 槽位保持 once。
- 旧配置保留原视觉：非摸头 peek-out 保持探头 once，摸头上的 peek-out 转为 happy-sway，其他 once 保留为明确 loop 副本。
- 迁移可重复执行，保留素材、时长、触发和自定义模板；新保存、复制和包往返不重新套用旧槽位规则。
- 验证 registry、runtime、模板页、蓝图与真实 WebView 浏览器；运行 `npm test`、`npm run build`、`npm run docs:check`。

## 风险与回滚

读取旧套组与包时迁移模板引用，因此需要明确版本边界与回归；不直接改用户本机私有偏好。旧 `peek-out` ID 保留 once 运动，不改写无关数据。若回滚代码，新的显式 loop 模板及语义版本应一起保留或转换，不能静默删掉引用。

## 验收证据与回填

- 迁移入口：`src/suite/pet-action-template-playback-migration.ts`。缺失 `actionTemplatePlaybackVersion` 的旧 head-pat 默认 / peek-out 显式转 happy-sway、notice-pop 转 notice-loop；其他有效 once 生成 suite-owned loop 副本。canonical 优先并迁移 removed 组；新套组与新保存使用版本 2，存储、复制、portable 与 `.zpet` 往返保留标记。
- `npm test`：309 个文件通过，3772 项通过、1 项跳过。包含跨槽位 builtin / copy、runtime、共享预览、蓝图、模板页和 12 项迁移回归。
- `npm run build`：通过（含 TypeScript 检查与 Vite 构建）。
- WebView 浏览器：在内存 smoke 控制台把大哭组改为 happy-sway，实际 computed transform 采样从正 X 到负 X、保持 loop，5 秒组停留后回 idle；head-pat 改为 peek-out 后保持 once，完成后 hold 素材并按组时长回 idle。模板库也分别显示与播放两种模板，图片加载完整。
- 视觉检查：1100×760、820×620、560×420，DPR 2，页面 scrollWidth 均等于 clientWidth；模板摘要、播放类型和名称可读，无新增控件重叠。预览截图：`/tmp/zpet-happy-sway-crying-preview.png`；三尺寸截图：`/tmp/zpet-template-playback-{1100x760,820x620,560x420}.png`。
- 截图是本机临时证据，不入 Git、不保证长期保留。可复现入口为 `http://127.0.0.1:1420/?view=console-smoke&section=blueprint`，依次在大哭组选择快乐摇摆、摸头组选择探头显现并点击试演；不写用户日常偏好。安装版与 DComp 未作为本次验收对象。
- 已回填动作编辑产品说明、开放包产品说明、motion semantics、preview lifecycle、runtime、动作组、preferences 与 package 契约。`npm run docs:check`、`git diff --check` 通过，任务索引已重新生成。
