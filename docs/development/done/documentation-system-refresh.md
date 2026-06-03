# Docs 系统整理路线

> 类型：development task plan
> 创建日期：2026-05-23
> 状态：done
> 触发背景：docs 目录经过一段时间演进后，长期事实源整体仍有效，但任务型导航不足，部分 `.done.md` 架构文档、设计文档和 development 状态已经出现漂移

## 背景

本项目主要由 Agent 推进编码，`docs/` 的核心价值不是写给人慢慢通读，而是让 Agent 能在开工前快速建立项目心智模型、定位目标代码、识别当前事实源与历史材料的边界。

当前文档系统的原始分层仍然成立：

- `docs/README.md` 解释长期事实源、历史追溯、草稿、issue 和 learning 的目录边界。
- `docs/architecture/INDEX.md` 按 `runtime / assets / state / ai` 组织长期技术边界。
- `docs/architecture/codebase-organization.done.md` 仍是当前最有效的源码定位入口。
- `docs/product/INDEX.md` 和 `docs/design/INDEX.md` 能把产品定义、视觉设计与架构边界分开。
- `docs/development/` 保留较大工程任务的波次、验收与长期文档回填记录。

但项目近期演进后，主要问题已经从“目录混乱”变成：

- Agent 需要任务型导航，而不是只读全量索引。
- 部分 `.done.md` 文档已经和当前代码事实不完全一致。
- 非 architecture 文档缺少轻量状态分组，已完成任务仍可能占据“当前任务”。
- `issue/`、`learning/` 对排障有价值，但没有索引，旧路径也容易误导定位。
- `superpowers/` 和 learning 中大量历史路径不能再作为当前代码地图使用。

这份 development 文档用于把本轮 docs 整理拆成可分步推进的任务，避免一次性重写文档系统。

## 目标

- 保持现有 docs 信息架构，不重做目录体系。
- 为 Agent 增加更短的任务型导航入口。
- 修复已确认漂移的长期架构文档，尤其是 runtime 行为链路。
- 让 development 文档按 `active / done / deferred` 更清晰地表达状态。
- 给 `issue/` 和 `learning/` 补轻量索引，提升 bug 排查入口质量。
- 为高变区域建立文档健康检查习惯，减少旧路径和过期状态长期残留。

## 非目标

- 不把所有历史 `superpowers/` specs / plans 改写成当前事实源。
- 不要求 learning 文档重写历史过程；只补当前事实来源或当前路径提示。
- 不在本任务中改变运行时代码、产品能力或 UI 行为。
- 不把所有文档都套用 architecture 的文件名状态规则。
- 不为了文档整洁删除仍有追溯价值的历史资料。

## 调查结论摘要

当前 docs 目录仍然对 Agent 友好，但需要补三类能力：

1. **快速定位能力**：从“我要改什么”直接跳到该读的文档和代码。
2. **状态准确性**：`.done.md` 和 development 当前任务列表要符合当前事实。
3. **漂移防复发**：旧路径、失效链接、`.DS_Store` 和完成后未回填文档要可被发现。

优先修复对象：

- `docs/architecture/runtime/pet-runtime.done.md`
- `docs/architecture/runtime/pet-orchestrator-design.done.md`
- `docs/architecture/runtime/pet-scheduler-design.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
- `docs/architecture/assets/pet-image-manager-design.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/design/desktop-pet-ui-design.md`
- `docs/design/context-menu-ui-design.md`
- `docs/architecture/runtime/action-editor-once-preview-lifecycle.done.md`
- `docs/development/README.md`

## 波次 0：Development 索引与任务入口收口

状态：done（2026-05-24）。

目标：

- 把本整理路线加入 `docs/development/README.md` 当前任务。
- 把 `docs/development/README.md` 从单一“当前任务”整理为 `active / done / deferred`。
- 重新核对已完成 development 文档是否仍误挂在当前任务下。

重点检查：

- `docs/development/done/chat-window-ui-v2.md` 已标记 `done`，但目前仍容易被视作当前推进项。
- `docs/development/done/ai-service-preset-and-opencode-go.md` 已进入已完成任务。
- `docs/development/done/ai-connection-model-management.md` 顶部仍是 `in-progress`，但内部 wave 基本已完成，需要确认是否还有真实剩余项。
- `docs/development/deferred/ai-api-format-expansion.md`、`docs/development/done/ai-pet-action-tool-call-capability-expansion.md` 虽然有 deferred / post-MVP 内容，但已完成部分应避免被误读为仍在主线开发。

验收：

- `docs/development/README.md` 能一眼区分当前要推进、已经完成、后续暂缓的任务。
- 每篇 development 文档的顶部状态与 README 分组一致，或 README 明确说明为什么不一致。

完成记录：

- `docs/development/README.md` 已拆成 `Active`、`Done` 与 `Deferred / Post-MVP` 三组。
- `chat-window-ui-v2.md` 和 `ai-service-preset-and-opencode-go.md` 已留在已完成任务；`documentation-system-refresh.md` 是当前唯一 active development 任务。
- `ai-connection-model-management.md` 的顶部状态已从笼统 `in-progress` 更新为“wave 4 已完成，仅余风险记录”。
- `ai-api-format-expansion.md` 已从当前任务移入 `Deferred / Post-MVP`，说明主线波次 0-4 已完成，只有波次 5 高级方言暂缓。
- `ai-pet-action-tool-call-capability-expansion.md` 已移入已完成任务，并保留后续频率限制等风险为另行评估项。

## 波次 1：Agent 快速导航入口

状态：done（2026-05-24）。

目标：

- 新增 `docs/AGENT_NAV.md`，或在 `docs/README.md` 中增加同等强度的“Agent 快速导航”章节。
- 在 `docs/architecture/INDEX.md` 增加“按任务查找”短表。
- 明确 `docs/architecture/codebase-organization.done.md` 是“找源码目录”的快捷入口。

建议导航表覆盖：

- 项目概览：`docs/architecture/overview.md`
- 找源码目录：`docs/architecture/codebase-organization.done.md`
- 改主桌宠窗口：`docs/architecture/overview.md`、`docs/architecture/state/control-surface.done.md`、`src/pet-app/`
- 改 runtime mode / scheduler / orchestrator：`docs/architecture/runtime/*`
- 改动作编辑：`docs/product/动作编辑产品说明.md`、`docs/architecture/runtime/pet-action-group-contract.done.md`、`src/console/`、`src/suite/`
- 改素材、套组、`.zpet`：`docs/architecture/assets/*`、`docs/architecture/state/pet-suite-*.done.md`、`src/asset-store/`、`src/suite/`
- 改 AI provider / 设置 / 聊天：`docs/architecture/ai/*`、`docs/product/AI桌宠聊天产品说明.md`、`src/ai/`、`src/chat/`、`src/console/ai-settings*.ts`
- 改 UI 视觉：`docs/design/INDEX.md` 和对应设计文档
- 改 Tauri 窗口或命令：`docs/architecture/host-shell-windowing.done.md`、`src/shell/`、`src-tauri/src/commands/`

验收：

- Agent 从顶层 docs 入口能在 1-2 次跳转内定位到目标代码区域。
- 快速导航只引用长期事实源，不把 `superpowers/` 当作默认入口。

完成记录：

- 已新增 `docs/AGENT_NAV.md`，按任务类型映射长期文档与当前代码区域。
- `docs/README.md` 已把 `AGENT_NAV.md` 列为 Agent 开工前入口。
- `docs/architecture/INDEX.md` 已增加架构层“按任务查找”短表，并明确 `codebase-organization.done.md` 是找源码目录和组合根的快捷入口。
- 快速导航只链接 `architecture/`、`product/`、`design/`、`development/README.md` 等当前事实入口；`superpowers/`、`learning/` 仅作为避免误读说明出现。

## 波次 2：Runtime 行为链路文档修复

状态：done（2026-05-24）。

目标：

- 更新 runtime 三件套，使 `.done.md` 与当前 `src/runtime/` 事实一致。
- 重新核对 `pet-action-group-contract.done.md` 的状态；若未能一次修完，应先改为 `.stale.md` 或在索引中标注需要核对。

重点修复：

- `pet-runtime.done.md` 的 `PetMode` 模式列表已经过旧，需要覆盖 `rest-popsicle`、`rest-looking`、`feedback-phone-call` 和 `expression-*`。
- `pet-orchestrator-design.done.md` 仍有早期“Future Working State”语境，需要对齐当前 `toggle-working`、`play-action-group`、trigger binding 和 runtime action group mode。
- `pet-scheduler-design.done.md` 需要补当前 rest candidate、`actionGroupId` target、duration override、return timer reschedule 和 AI/action trigger 相关边界。
- `pet-action-group-contract.done.md` 需要消化“当前已知漂移”，对齐 `src/suite/pet-action-editor-model.ts` 中的 state group、action group projection、editable/resolvedVisual/summary/authoringPolicy。

验收：

- runtime 相关 `.done.md` 不再把当前已落地能力写成 future。
- `docs/architecture/INDEX.md` 中这些文档的简介仍准确。
- 关键代码路径指向 `src/runtime/`、`src/suite/`、`src/console/` 的当前文件。

完成记录：

- `pet-runtime.done.md` 已补齐当前 `PetMode`、runtime action group command、trigger binding、runtime projection 与 `feedback-phone-call` 边界。
- `pet-orchestrator-design.done.md` 已去掉过期 Future Working 语境，补齐 `toggle-working`、`play-action-group`、`expression-*`、回退规则与 applied action 选择逻辑。
- `pet-scheduler-design.done.md` 已补齐 rest target candidates、`actionGroupId` target、`scheduler.free-activity` trigger binding、duration override、return timer reschedule 与避免连续重复候选规则。
- `pet-action-group-contract.done.md` 已把“当前已知漂移”更新为当前落地模型，明确 `definition` / `editable` / `resolvedVisual` / `summary` / `authoringPolicy` / runtime projection 的层次。
- 只读子代理已核对上述四篇文档对应代码事实，结论是修订后可继续保持 `.done.md`，无需降级为 `.stale.md`。

## 波次 3：Assets、Suite 与状态边界文档修复

状态：done（2026-05-24）。

目标：

- 补强图片管理器与素材解析文档。
- 修复 suite package 文档中的旧示例和失效链接。

重点修复：

- `pet-image-manager-design.done.md` 增加当前 `PetVisualSlot = PetMode`、expression 扩展槽位、`AssetRegistryEntry`、`SuiteAppearanceRefs`、installed asset registry 的衔接说明。
- `pet-suite-package-and-asset-store.done.md` 的 manifest 示例从旧 `restConfig` 口径更新到 `schedulerConfig + action group duration + legacy compat`。
- 修复 default-suite-template-and-working-copy 的旧状态链接，实际文件已是 `default-suite-template-and-working-copy.done.md`。

验收：

- 新 Agent 能从文档判断“素材引用、套组图库、installed asset store、`.zpet` manifest”分别归哪个模块。
- 文档示例不再引导新增代码继续写旧 schema。

完成记录：

- `pet-image-manager-design.done.md` 已补齐 `PetVisualSlot = PetMode`、expression 扩展槽位、默认回退、`AssetRegistryEntry` / `InstalledAssetRegistry` / `SuiteAppearanceRefs` 与 image manager 的边界。
- `pet-suite-package-and-asset-store.done.md` 的 manifest 示例已从旧 `restConfig` 主入口更新为 `schedulerConfig + actionGroups[].durationMs + package asset refs`，并明确旧 `restConfig` 只作为导入 / migration 兼容入口。
- `pet-suite-package-and-asset-store.done.md` 已补充导出打包 appearance refs、action group refs、suite gallery items，并用 user asset -> package asset map 去重的当前事实。
- `pet-suite-package-and-asset-store.done.md` 已补充导入时安装 package asset 为 `user:imported/<package-id>/<asset-id>`、重写 refs、避免重复导入 matching imported suite 的当前事实。
- 已修复 default-suite-template-and-working-copy 的旧状态链接，包含 `pet-suite-package-and-asset-store.done.md` 和 `pet-suite-profile-boundary.done.md` 中的引用。

## 波次 4：Design、Product 与聊天 UI 回填

状态：done（2026-05-24）。

目标：

- 修复设计文档旧路径。
- 补齐聊天窗口长期 UI 设计文档。
- 控制产品文档中的技术细节密度。

重点修复：

- `desktop-pet-ui-design.md` 中旧 `src/pet-runtime.ts`、`src/pet-runtime-renderer.ts`、`src/pet-visual-frame.ts` 路径改为当前路径。
- `context-menu-ui-design.md` 中旧 `src/pet-stage.ts`、`src/pet-control-surface.ts`、`src/styles.css` 路径改为当前 `src/runtime/pet-stage.ts`、`src/pet-app/control-surface.ts`、`src/styles/pet-stage.css` 等。
- `action-editor-once-preview-lifecycle.done.md` 的实现/测试落点更新到 `src/console/action-editor.ts`、`src/console/action-editor-panel.ts`、`src/console/action-editor-preview.test.ts`、`src/styles/action-editor.css` 等。
- 从已完成的 `chat-window-ui-v2.md` 回填长期设计文档，例如 `docs/design/chat-window-ui-design.md`，并加入 `docs/design/INDEX.md`。
- 视情况把 `AI桌宠聊天产品说明.md` 中过细的 provider / apiFormat 技术细节下沉或改成架构引用。

验收：

- 设计文档中的代码地图不再指向已经迁移的旧主实现文件。
- 聊天窗口有稳定 design 入口，而不是只能读 development 历史计划。

完成记录：

- `desktop-pet-ui-design.md` 中旧 `src/pet-runtime.ts`、`src/pet-runtime-renderer.ts`、`src/pet-visual-frame.ts` 路径已更新到当前 `src/runtime/` 与 `src/asset-store/` 落点。
- `context-menu-ui-design.md` 中旧 `src/pet-stage.ts`、`src/pet-control-surface.ts`、`src/styles.css` 路径已更新到 `src/runtime/pet-stage.ts`、`src/pet-app/control-surface.ts`、`src/styles/pet-stage.css`。
- `action-editor-once-preview-lifecycle.done.md` 的样式落点已从聚合入口 `src/styles.css` 更新为 `src/styles/action-editor.css`。
- `chat-window-ui-v2.md` 中聊天样式落点已从聚合入口 `src/styles.css` 更新为 `src/styles/chat.css`。
- 已新增 `docs/design/chat-window-ui-design.md`，把已完成的聊天窗口 UI v2 计划回填为长期设计规范，并对齐当前 `src/chat/`、`src/bootstrap/chat-view.ts`、`src/shell/pet-chat-window.ts` 与 `src/styles/chat.css` 落点。
- `docs/design/INDEX.md` 已加入聊天窗口设计入口、阅读顺序和边界说明。
- `AI桌宠聊天产品说明.md` 已把过细的 provider / apiFormat / endpoint / 模型发现细节收回为产品层能力描述，并指向 `ai-provider-configuration.done.md`、`ai-provider-integration.done.md` 与 `ai-credential-boundary.done.md`。
- `action-editor-once-preview-lifecycle.done.md` 的测试落点已更新为 `src/console/action-editor-preview.test.ts`。
- `pet-asset-geometry-boundary.done.md` 中 resize issue 链接已更新到 `docs/issue/closed/2026-04-27-pet-suite-resize-geometry-fallback.md`。
- `pet-action-motion-semantics.done.md` 中已落地的命名边界段落不再保留“当前已知漂移”措辞，避免 `.done.md` 状态与文档健康检查冲突。

## 波次 5：Issue、Learning 与历史资料索引

状态：done（2026-05-24）。

目标：

- 给 `docs/issue/` 和 `docs/learning/` 补轻量索引。
- 保留历史经验，但避免旧路径误导当前定位。

建议处理：

- `docs/issue/README.md`：列出 active issue、closed issue、关联架构文档、当前剩余风险。
- `docs/learning/README.md`：按 resize、motion handoff、runtime preview 等主题分组。
- learning 文档顶部增加“当前事实来源/当前对应代码路径”提示；历史正文可以不重写。
- closed issue 中的旧路径可以保留，但顶部应提示“历史路径，当前代码位置见 architecture/codebase organization”。

验收：

- Agent 排查 resize、motion handoff、AI diagnostic history 等问题时能先看到对应经验入口。
- learning 不再被误当作当前代码地图。

完成记录：

- 已新增 `docs/issue/README.md`，按 active / closed issue 建立入口，并为 AI diagnostic history、suite gallery storage、resize geometry fallback、display scale blur、motion handoff 标注当前事实来源和代码入口。
- 已新增 `docs/learning/README.md`，按 resize / window layout 与 motion handoff 分组，明确先读 architecture 当前事实，再读历史复盘。
- 所有 `docs/learning/*.md` 顶部已增加当前事实来源、当前对应代码路径和历史正文定位提示。
- `docs/issue/closed/*.md` 顶部已增加历史路径提示，避免旧 `src/styles.css` 或旧 `src/pet-*.ts` 路径被误当作当前代码地图。

## 波次 6：文档健康检查

状态：done（2026-05-24）。

目标：

- 建立低成本的 docs 健康检查，后续可手动运行或纳入测试。

建议检查项：

- docs 中引用的 `src/...`、`src-tauri/...` 路径是否存在。
- docs 中是否有已经失效的架构状态链接。
- `docs/development/README.md` 中 done 文档是否仍在 active/current 分组。
- docs 目录是否残留 `.DS_Store`。
- architecture `.done.md` 是否包含明确的“当前已知漂移”段落。

验收：

- 至少形成一条可复制的检查命令或脚本。
- 检查结果能指导人工修文档，而不是要求机械修改历史追溯资料。

完成记录：

- 已新增 `ops/check-docs-health.mjs` 和 `npm run docs:check`。
- 当前检查覆盖：长期事实入口中的 `src/...` / `src-tauri/...` / `docs/...` 路径存在性、失效架构状态链接、development done 文档分组、docs 下 `.DS_Store`、architecture `.done.md` 中残留的“当前已知漂移”段落。
- 检查范围刻意排除 `superpowers/`、`draft/`、历史 issue 正文与 learning 正文的路径硬失败，只让这些历史资料通过新索引和顶部提示指向当前事实来源。
- 已删除 docs 目录下残留的 `.DS_Store`。
- `npm run docs:check` 已通过。

## 2026-05-24 收尾复核

状态：done。

本轮复核确认 docs 系统整理路线已经进入维护态，而不是继续占用 active development 任务：

- `docs/development/README.md` 当前 `Active` 为空，本文已列入 `Done`。
- `package.json` 暴露 `npm run docs:check`，实际执行 `node ops/check-docs-health.mjs`。
- `npm run docs:check` 当前通过，未发现 active facts 入口中的缺失路径、失效架构状态链接、`.DS_Store` 残留、done development 文档误挂 active，或 architecture `.done.md` 中残留的“当前已知漂移”段落。
- `ops/check-docs-health.mjs` 的检查范围继续只覆盖当前事实入口；`docs/superpowers/`、`docs/draft/`、历史 issue 正文与 learning 正文仍作为追溯资料，不做路径硬失败。

后续推进方式：

- 新增长期事实文档或移动代码路径后，优先运行 `npm run docs:check`。
- 如果检查失败，先判断失败来源属于当前事实入口还是历史追溯资料；当前事实入口应修正，历史资料应通过索引或顶部提示导向当前事实。
- 若未来发现高变区域仍持续漂移，再新增一篇更具体的 development 路线，不继续扩展本文波次。

## 维护规则

- 每一波次落地后，应同步更新本文件对应波次状态。
- 如果某篇 architecture 文档暂时无法修到与代码完全一致，应优先降级状态或在索引中标注需要核对。
- 修改代码边界时，同一提交应更新对应长期文档；修改 development 任务完成状态时，应同步更新 `docs/development/README.md`。
- 对高变 AI 文档，凡是 `ai-provider-catalog`、`ai-service-preset-catalog`、`ai-model-routing`、`ai-settings-store`、Tauri AI command 有显著变化，都应检查 AI product / architecture / development 三层是否需要回填。

## 参考事实源

- `docs/README.md`
- `docs/architecture/INDEX.md`
- `docs/architecture/overview.md`
- `docs/architecture/codebase-organization.done.md`
- `docs/product/INDEX.md`
- `docs/design/INDEX.md`
- `docs/development/README.md`
