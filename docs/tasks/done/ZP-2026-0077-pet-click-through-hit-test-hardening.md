ID: ZP-2026-0077
Kind: bug
Priority: P1
Title: 桌宠透明区域点击穿透与命中测试加固
Owner: qzq
Created: 2026-09-25
Updated: 2026-09-26
Scope: runtime / host-shell / assets
Source: 用户反馈与鲸鱼娘截图场景
Parent: -
Children: -
External-Issue: -
Severity: medium
Depends-On: -
Related: docs/tasks/invalid/ZP-2026-0004-resize-native-drag-click-through-stale-interactivity.md、docs/architecture/host-shell-windowing.done.md、docs/architecture/assets/pet-image-manager-design.done.md

# 桌宠透明区域点击穿透与命中测试加固

## 当前交接摘要

Phase 1 已实现：alpha 失败保守穿透、分类诊断与退避恢复、同步点击保护、异步请求代次、可见素材快照及二维变换逆映射。Phase 2 独立持久化 mask 仍为非目标。本轮维持 WebView 整窗交互模型；无法重放已经被原生窗口截获的点击。

全量 270 个测试文件（2998 项通过、1 项既有跳过）、生产构建、浏览器鲸鱼娘逐点采样与点击验证均已通过；隔离 macOS WebView 已成功导入 19 项真实素材并通过 asset protocol 读取 alpha。原生后层按钮、菜单、拖拽和 resize 的鼠标实测已由用户人工验收通过（2026-09-26），任务收尾归档。

## 目标

- PNG/WebP 通过 asset protocol 加载时可被 Canvas 读取 alpha。
- 命中测试失败时不再默认阻挡整张透明卡片。
- 已完成 raster 解析后，点击事件不能因 100ms 轮询滞后把透明点误送进反馈动作。
- 光标快速移动时，旧的异步命中结果不能覆盖较新的窗口交互状态。
- 保持主体点击、右键菜单、拖拽和 resize 控制面行为兼容。

## 计划分步交付

### Phase 1 — 运行时加固（首个实现波次）

1. `src/runtime/pet-hit-test.ts` 的图片加载在设置 `src` 前指定 `crossOrigin = "anonymous"`；将 CORS 视为诊断假设，记录并区分图片未 ready、decode、Canvas `getImageData` 和 SecurityError。
2. raster 失败返回 `false`，保持 click-through；失败缓存必须区分稳定不支持与临时失败，并在 appearance/asset URL、协议就绪、窗口可见性或退避重试时失效，避免一次失败永久禁用素材。
3. 增加已 settle raster 的同步查询接口，卡片 click handler 在 dispatch 反馈动作前再次检查当前点。
4. `syncInteractivityFromCursor()` 增加请求代次；pointermove 触发即时刷新，低频轮询继续作为 watchdog。由于窗口进入 `interactive=false` 后可能收不到 pointermove，native interactivity 刷新仍是必要路径；代次只负责丢弃旧结果，不能代替及时刷新。
5. 命中测试必须绑定当前正在显示的 resolved visual/material 快照，确保 `assetKey`、`src` 和 `hitTestSrc` 一致；坐标映射需明确 flip、translate、scale、tilt 等 CSS transform，动画过渡期间采用 DOM 逆变换或保守穿透策略。
6. 为 CORS/解码诊断、同步点击保护、失败穿透、素材快照绑定和坐标变换添加回归测试。

### Phase 2 — 资产命中 mask（后续）

在安装 / 导入阶段基于 `hitTestSrc` 的素材 alpha 生成低分辨率 bitset mask，metadata 至少包含源 hash、尺寸、alpha threshold、边缘膨胀策略和算法版本，作为 installed asset metadata 投影给 runtime。每个 action-group material 都要有独立 mask；运行时优先消费与当前 resolved visual 绑定的 mask，Canvas 仅作为兼容回退。控制台提供 mask 预览与少量边缘膨胀调节后，再考虑扩展 `.zpet` portable contract；旧版本、缺失或尺寸不兼容的 mask 必须失效并可重建。

## 验收标准

- 命中 raster 正常时，主体像素可以点击，透明像素可以穿透。
- raster 解码、Canvas 或 CORS 失败时，透明窗口不会整卡挡住后层应用。
- 已解析 raster 场景中，光标从主体快速移向后层按钮时，旧 interactive 状态不会触发摸头。
- 动作素材切换、翻牌和缩放/倾斜/位移动画中，命中源与当前可见 visual 保持一致；无法可靠逆变换时按保守穿透策略处理。
- 临时 decode/CORS/协议失败可在资源就绪或重试条件满足后恢复，不会永久污染同一素材的命中结果。
- 既有 resize、右键菜单、拖拽和视觉翻牌测试保持通过。
- `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过；失败项若来自既有未修改 ops，须记录明细。

## 非目标、风险与回滚

- 本轮不实现独立 hit mask 的导入、编辑或 `.zpet` manifest 扩展。
- 本轮不改 Tauri 原生 per-pixel hit-test；该能力仍受平台窗口 API 约束。
- 安全失败会让素材主体暂时不可点击，但避免遮挡用户工作区；后续 Phase 2 用持久化 mask 消除该取舍。
- pointermove 不能作为唯一刷新机制；若 native 窗口已经拦截事件，仍需依赖轮询、窗口状态变化和资源就绪回调。
- 回滚方式为恢复 `pet-hit-test.ts` 的失败分支和同步 click guard；CORS 设置可独立保留。

## 证据与回执

### 自动化与实现证据（2026-09-26）

- `src/runtime/pet-hit-test.test.ts` 覆盖 CORS 设置顺序、未 ready、decode/timeout/Canvas/SecurityError 分类、失败穿透、退避恢复、缓存身份与异步后来源/几何核对。
- `src/runtime/pet-hit-test-geometry.test.ts` 覆盖位移、非等比缩放、旋转、嵌套变换、稳定背面、透明度与不支持几何的保守穿透。
- `src/runtime/pet-runtime-hit-test.test.ts` 覆盖原生坐标/alpha/串行写入乱序、detach、pending 立即释放、素材 revision、同步 click/mousedown/contextmenu 保护，以及键盘激活和拖拽抑制恢复。
- `pet-runtime.test.ts` + 新 coordination 回归共 103 项通过；既有集成测试显式注入 hit tester，避免依赖 jsdom 未加载图片时已删除的整卡 fallback。
- `npm test -- --maxWorkers=2`：270 个测试文件全部通过，2998 passed / 1 skipped；`npm run build`：类型检查与 Vite 生产构建通过。`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 均通过。
- 早先全量测试恰逢并行补充键盘/拖拽回归，新测试读取了已缓存的旧 runtime，产生 2 项暂态失败；停止源码修改后重跑全量已通过。

### 浏览器验证（2026-09-26）

- 入口：本机 Vite `http://127.0.0.1:1421/local/zp0077-qa/hit-test.html`，使用生产 stage CSS、renderer、runtime 和 alpha tester，鲸鱼娘 idle / working 原图；QA 页面位于忽略目录，不属于交付代码。
- 窗口：1100×760、820×620、560×420，DPR 1；横/纵 overflow 均为 0。
- 每个尺寸检查原始、translate(19,-11)+scale(1.17)、translate(12,8)+rotate(17deg)+scale(.83,1.1) 三种状态，各 256 个采样点（53 主体、203 透明），共 2304 次判定，0 不一致；页面无新增布局或素材问题。
- 真实浏览器鼠标由主体移至透明点并点击：保持 idle、interactive=false；回到主体点击：feedback-head-pat、interactive=true。
- 本机临时证据 `/tmp/zp0077-browser-matrix.json` 与 `/tmp/zp0077-browser*.png` 不入 Git，不承诺长期保留。可按上述尺寸和变换，以源 alpha 与逆变换后的命中结果逐点比较复现。

### 原生 WebView 验收

- 使用隔离的 `com.qzq.zpet.hit-test-qa` 测试构建与独立应用数据目录，devUrl 1421，不修改日常实例偏好；目标是核对鲸鱼娘 asset protocol alpha、主体点击、透明点后层按钮、右键菜单与 resize。
- WKWebView 已完成真实 `.zpet` 导入（19 个资产）；使用生产 app、独立偏好仓库及 `asset:` URL，1024×1024 PNG alpha 读取成功，392×512 / DPR 2 窗口内同时得到主体 hit 与透明 miss，未出现 SecurityError。证据临时记录于 `/tmp/zp0077-native-report.jsonl`，不入 Git。该结果不证明用户最初现场不存在 CORS 故障。
- 2026-09-26 Mac 解锁后由用户人工验收：此前遗留的后层按钮真实点击、主体原生点击、右键菜单、拖拽与 resize 全部通过，遗留验收项关闭，任务移入 done。DComp 按仓库约定不纳入本轮门禁。

## 长期结论回填

已同步 `docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/assets/pet-image-manager-design.done.md` 与 `docs/architecture/host-shell-windowing.done.md`，说明素材快照、命中几何、失败重试、诊断隐私及整窗穿透的边界。

## 收尾记录

- 2026-09-26 用户人工验收通过，实现、回归、长期文档回填与本收尾记录落在当前 `dev` 分支同一提交。
- 复现路径：先运行 `npm run dev -- --config local/zp0077-qa/vite.config.ts --port 1421`，再启动 `/tmp/ZP0077QA.app`；普通 1420 开发实例未停止。测试入口与命令保留在忽略目录 `local/zp0077-qa/`，临时应用 `/tmp/ZP0077QA.app`，配置 `/tmp/zp0077-tauri.conf.json`；仅测试数据目录 `com.qzq.zpet.hit-test-qa`。
- 长期结论已回填 architecture 三篇文档；Phase 2 持久化 hit mask 作为后续独立任务推进，不在本任务范围内。
