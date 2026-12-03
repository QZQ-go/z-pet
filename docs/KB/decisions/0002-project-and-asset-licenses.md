# z-pet 代码与角色素材许可证

- Status: accepted
- Date: 2026-09-14
- Deciders: qzq
- Sources: [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)、本次对话确认（代码 MIT、角色素材 CC BY-NC-SA 4.0）

## Context

ZP-2026-0022 将 Pi 执行层推进为可分发组件时已清点第三方依赖许可，但 z-pet 自身一直没有根 `LICENSE`，任务因此留在 verifying，且阻塞公开发行前的维护者审阅。此前维护者被请求在代码 MIT / Apache-2.0 / 保留现状之间选择，并为角色素材（小Z、Q小舞）单独划定授权边界。

角色素材由 Banana Pro AI 出图加 z-pet-tool 管线人工加工产出，随安装包分发；产品方向本身鼓励套组与二次创作（Hatch、开放桌宠包）。

## Decision

- 代码与文档：MIT。落地为根 `LICENSE`，`package.json` 的 `license` 字段为 `MIT`。
- `src/assets/` 中的角色美术素材（`pet-*.webp`）采用 CC BY-NC-SA 4.0，完整条款见 `src/assets/LICENSE.md`。第三方技术图标、外部子模块与第三方许可文本按各自上游条款处理。
- 随应用分发的角色素材对最终用户同样按 CC BY-NC-SA 4.0 授权。
- 2026-11-29 补充：`src/assets/story/windbell/` 下 28 张风铃镇插画由 qzq / z-pet 按 CC BY-NC-SA 4.0 授权，范围与角色素材分别说明，完整文本仍由 `src/assets/LICENSE.md` 提供。
- 2026-11-29 补充：`ops/authoring/zpet-tool-v2.lock.json` 列明的四个 `QZQ/z-pet-tool` 文件确认属于同一维护者，并按 MIT 纳入本仓库；来源 commit 和文件哈希保留在锁文件。
- 2026-11-30 核对并移除未使用的 Tauri、Vite 与 TypeScript starter 图标。保留的 Git 历史仍含这些上游图标，具体来源与许可例外记于 `NOTICE.md`。首次源码公开时按[源码迁移检查表](../../ops/public-source-migration-checklist.md#阶段-4-完成逐项许可证与分发通知清点)核对第三方素材和分发通知。

## Consequences

- 他人可自由复用代码（含商用）；小Z / Q小舞等角色素材仅限署名、非商用、相同共享。
- 同人二创与分享获得明确授权，与套组 / Hatch 产品方向一致；第三方不得将角色形象用于商业产品。
- 素材主要为 AI 生成，各司法辖区对生成物的版权认定不一，NC / SA 条款的可执行性存在现实限制；本决策的首要价值是明确授权边界与善意使用者预期，而不是绝对排他。
- 公开发行前仍需维护者审阅凭据与权限边界（ZP-2026-0022 剩余项）；Pi 第三方清单不能被当作全应用许可审计。

## Alternatives

- 代码 Apache-2.0：专利授权更显式，但对个人维护的桌宠项目收益有限、文本更重，放弃。
- 素材 CC BY-NC 4.0：不要求改编作品同样共享，容易被闭源圈用，选择 SA 收紧。
- 素材保留所有权利：最严格，但抑制同人二创、与产品方向冲突，且 AI 生成素材的版权基础使严格执行底气有限。
- 素材 CC BY 4.0：允许商用，等于放弃角色商业控制，不适合吉祥物型角色。
