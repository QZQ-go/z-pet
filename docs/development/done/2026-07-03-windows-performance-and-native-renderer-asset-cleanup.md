# Windows Performance and Native Renderer Asset Cleanup

> 状态：done
> 创建日期：2026-07-03
> 关联路线：`docs/development/done/2026-06-25-windows-visible-pet-performance-roadmap.md`、`docs/development/done/2026-06-26-windows-native-pet-surface-spike.md`、`docs/development/deferred/2026-06-27-windows-native-pet-renderer-roadmap.md`

## 背景

Windows 可见桌宠性能优化已经形成一条较长证据链：先完成 WebView 透明窗口路线的 idle driver、窗口面积收敛、低功耗 profile 与测量脚本，再验证 layered native surface，随后把 native surface 正式化为可选 renderer 后端，并补 packaged smoke 与 flip parity 观察。

2026-07-03 的整理结论是：这些工作不再作为 MVP active development 路线继续推进。MVP 默认主桌宠继续使用 WebView renderer；Windows native renderer 保留为 post-MVP 性能实验资产。

## 产品决策

- Windows 默认主桌宠 renderer 保持 WebView。WebView 仍完整承接当前动作编辑、CSS motion preset、双面翻牌、once / loop handoff、控制面和 authoring 体验。
- Windows native renderer 不进入 MVP 默认化路线。原因不是 layered window 或单段 flip 失败，而是 native frame playback 会把 WebView 天然叠加的 DOM / CSS motion、flip、once / loop handoff 拆成预烘焙帧与相位管理，动作设计和调试成本高于当前 authoring 体验。
- native renderer 只能作为显式实验性低功耗后端或开发验证入口保留；`performancePowerMode=low-power` 不能自动推导为 native renderer。
- 后续若重启 Windows 低功耗路线，应优先研究以 WebView renderer 作为动作事实源的自动录制 / 离屏采样 / spritesheet 烘焙，而不是逐个动作手调 native 参数。

## 实验结论

- WebView 透明置顶窗口的持续 idle 合成成本是结构性问题。持续 `24fps` / `15fps` 没有稳定优于默认 `30fps`；间歇式 idle 虽然指标更低，但 rest 段等价于可见桌宠静止，产品语义不成立。
- WebView 路线的有效工程资产是：统一 performance profile、idle animation driver、窗口面积合同、状态化合成提示、低功耗 profile、Windows process-tree 测量脚本。这些已经沉淀到 runtime / shell / design / architecture 文档。
- Layered native surface 的低功耗方向成立。`30fps / 320px`、`30fps / 640px`、release-profile dev、action-switch、repeated action soak 和 packaged smoke 都给出正向证据；透明边缘、拖动、透明区点击穿透、右键打开控制台和退出清理通过人工或自动 smoke。
- DirectComposition 子路线暂停。当前实现卡在 surface / visual 呈现层，且缺少桌宠生态成功背书；除非后续有新的可见内容证据，不作为默认下一步。
- Flip parity 已证明 native 单段翻牌有可打磨空间，但 action handoff 仍出现“先停、再翻、再恢复”的连续性问题。该问题是暂停默认化的关键工程 / authoring 成本信号。

## 文档整理结果

- `docs/development/done/2026-06-25-windows-visible-pet-performance-roadmap.md`：归档 WebView 性能优化路线与 A/B 结论。
- `docs/development/done/2026-06-26-windows-native-pet-surface-spike.md`：归档 layered native surface Go 证据与 DirectComposition 暂停结论。
- `docs/development/deferred/2026-06-27-windows-native-pet-renderer-roadmap.md`：保留 post-MVP native renderer 重启所需的正式路线、开放问题与证据摘要。
- `docs/development/done/2026-07-03-windows-native-renderer-packaged-validation.md`：归档 packaged smoke runner 与 app data isolation / packaged action automation 的暂缓决策。

## 本机资产整理规则

`local/performance/visible-pet/` 是 gitignored 的本机证据仓库，不提交原始采样。长期只在 development 文档中保留精简摘要、关键指标、运行口径和人工观察结论。

建议保留的本机证据目录 / 报告：

- WebView baseline 与 A/B 摘要：`ab2-2026-06-26-*.md`、production default / low-power idle 短 smoke、当前默认 idle process-tree 报告。
- Native spike 正式证据：`2026-06-26-windows-native-surface-3x30.md`、`2026-06-27-windows-native-surface-30fps-320-3x30.md`、`2026-06-27-windows-native-surface-30fps-640-3x30.md`、`2026-06-27-windows-native-surface-30fps-640-dev-release-3x30.md`。
- Native renderer validation 正式证据：`native-renderer-validation/idle-dev-formal-2026-06-29`、`idle-release-formal-2026-06-29`、`action-switch-formal-2026-06-29`、`action-soak-formal-2026-06-29`、`packaged-smoke-2026-07-03`、`flip-parity-visual-check-2026-07-03`。

可以清理的本机临时资产：

- `dry-run-*` 报告和 dry-run 输出目录。
- runner smoke / short smoke 的重复临时目录，前提是正式矩阵或 roadmap 摘要已经覆盖同一结论。
- `tauri-dev-*.stdout.log` / `tauri-dev-*.stderr.log`、`parent.pid`、手动诊断临时日志和已无复盘价值的启动日志。
- 已被正式报告吸收的早期单次 process-tree smoke。

## 素材边界

Native renderer validation 产生的 frame cache、flip frames、截图、runner report、window snapshot 和日志都是派生验证资产，不是桌宠素材资产。

桌宠素材仍遵守既有边界：

- 官方内置素材进入 system asset registry / bundled assets。
- 用户和导入素材进入 AppLocalData asset store。
- 可分享套组通过 `.zpet` 的 `manifest.json + assets/ + thumbnails/` 表达。
- Hatch 或外部工具产物必须先形成开放包，再经过导入链路进入主应用。

Native renderer 不新增素材 registry，不读取套组包或 authoring directory，也不定义新的可分享桌宠格式。
