# UI 架构收敛验收（2026-10-13）

本报告承接 ZP-2026-0097 及 `.1` 至 `.6` 的浏览器、生产 WebView、跨窗口与透明合成验收。历史记录中的截图通道 / 原生环境阻塞已能在本机绕过；验收范围仍按各子任务原有消费者与领域边界确定。

## 版本、环境与证据保留

- 日期：2026-10-13；macOS 本机，WebView 渲染模式，Tauri 2。DComp 和 Windows 专项不在本次范围。
- 起始 HEAD：`fb19ce266c68f66526104eb3f606c270c30299ff`；验收时包含图库 ZP-2026-0119 的工作区修改，随后该工作由用户提交为 `68e74399`。本次修复在该提交之上验证。
- 浏览器：现有 Chrome 的 CDP 连接，Playwright 独立 context，DPR 1；开发入口 `http://127.0.0.1:1420/`。Ego 的导航 / DOM 可用，但截图仍超时，因此通过同机 Chromium 截图并实际观察。
- 原生：隔离 identifier / AppLocalData、独立 Vite `1435` 和 Cargo target；加载真正 `src/main.ts` 生产 view。macOS `CGWindow` 捕获窗口合成图，DPR 2。使用生产窗口 chrome policy。
- 截图、日志和临时编排均在忽略的 `local/qa/zp0097-*`、`local/e2e/theme-native/`；不提交 PNG，也不承诺这些本机文件永久可用。本报告保留可独立阅读的脱敏事实和方法。
- 临时探针只负责读取 DOM / service revision、编排窗口和故障注入；不直接赋值根主题，不替换生产 theme helper，不改变 Rust 权限 / capabilities。story / lab 等休眠入口仅在本地编排中开放，产品入口策略保持原样。

## 浏览器消费者与状态

所有下列成图均覆盖 light / dark 和 `1100×760`、`820×620`、`560×420`。主 Agent 观察了六图拼版，并检查相关窄窗原图。普通控制台 document 三档分别为 `1100/1100`、`820/820`、`560/560`（clientWidth / scrollWidth）；主滚动域为 `880/880`、`820/820`、`560/560`。

| 消费者 | 入口 / 操作 | 实测结论 |
| --- | --- | --- |
| AI 空连接 / 连接列表 | `?view=console-smoke&scenario=ai-empty|ai-list`，打开连接页 | 空态、中文长连接名、缺密钥状态和行内操作可读，无横溢 |
| AI 编辑 / 模型 / 服务商选择 | `scenario=ai-edit|ai-models`；空列表点击添加连接 | 内容内部滚动，560 档二级窗口最大 `512×388`，footer bottom=403，操作完整可见 |
| AI 高级 / 应用高级 | `scenario=ai-list` 的高级设置；`section=advanced` | settings group / standalone 行保持各自布局，窄窗由主内容滚动 |
| AI 概览 / 删除确认 | 连接更多菜单打开两种 dialog | 修复概览高度后，560 档为 `420×372`，bottom=396；body clientHeight=224 / scrollHeight=591，关闭入口可见 |
| AI pending / 连接失败 | 本地页面调用生产 `mountPetConsoleApp`，tester 为可控 Promise，完成时返回 network / 503 | pending 与失败两阶段各六图；失败提示可读，保留编辑内容和重试操作，不访问真实供应商 |
| 备份 / 旧设置 | 高级页打开导出；旧设置打开查看候选 | 导出弹窗和浏览器不可用反馈明暗三档通过；旧设置恢复行为另由业务测试负责 |
| 含凭据备份 / 导入预览 | 生产 backup panel + 隔离 summary / preview port | 密码表单、主操作、内部滚动通过；仅表单验收，没有执行导入或凭据恢复；原生导出能力另见下节 |
| 套组 / 图库 | `scenario=suite-list|gallery-assets` | 当前 renderer 明暗三档通过，真实内置图片和 fixture 图片加载成功 |
| 套组 / 图库菜单与确认 | 工具栏管理菜单、卡片更多、图库更多、套组详情 / 删除 | 上下边缘菜单布局、危险项、详情与确认 dialog 成图通过 |
| 图库预览 / 编辑 | 生产 `mountPetGalleryPreviewApp` + 隔离 canonical / 选图 payload | 图像已加载，预览与 inspector 无横溢，编辑输入、保存 / 取消完整可见，窄窗 inspector 内部滚动 |
| 动作列表 / 编辑 / 创建 / 素材 | `section=assets|action-editor|action-create`；打开动作组菜单、添加素材、管理素材 | 明暗三档的共享 menu / window / field 与领域预览正常；动画帧保持领域效果，长页面使用内容滚动 |
| Toast | 生产 `createPetConsoleToastController`，含长中文、撤销和关闭 | 明暗三档反馈文本及按钮可见；该截图验证 renderer，不代表一次真实撤销业务 |

本机复跑入口：`node local/qa/zp0097-browser.mjs`，`node local/qa/zp0097-extras.mjs`；可用 `QA_CASES` 选择具体场景。pending / failure 使用 `local/qa/zp0097-states.html`，备份预览 / 图库选图使用 `local/qa/zp0097-extras.html`。这些本机 harness 直接调用生产 mount，状态数据为明确的隔离输入。

### 键盘与控件状态

- AI / 套组工具栏 / 套组卡片 / 图库菜单，以及服务商 / 备份 / 旧设置窗口，light / dark × 三档共 42 组打开、方向键、Escape、回焦检查通过。
- 缺密钥 disabled、真实表单错误、危险菜单项、内部滚动与初始焦点沿用试点业务测试，并通过本轮成图复核；pending UI 用可控 tester 实际经过生产异步路径。
- `hover / pressed / selected / focus-visible / disabled / busy` 的共享 owner、token 闭集、独立 scrim / shadow / on-action 值继续由共享契约测试与既有参考页状态检查负责；没有新增主题专属页面配色。

## 原生九视图与持久化

原生矩阵为默认桌宠，以及 `console`、`chat`、`quick-input`、`story`、`gallery-preview`、`lab`、`pet-resize-editor`、`assistant-space` 八条生产 view，使用各自既有窗口 label。这些页面并非把 E2E observe 页重命名为九个窗口。

| 检查 | 实测事实 |
| --- | --- |
| 同时初始化 | 九视图均挂载业务 root，读取 light / revision=0，renderer errors 为空 |
| 广播与往返 | 通过生产高级页选择器提交 dark / revision=1、light / revision=2、dark / revision=3；九窗逐一追平，同轮 active suite 一致 |
| 新窗口初始化 | 逐个关闭并重开八个二级窗口，均读取 dark / revision=3 |
| 进程重启 | 完全结束隔离应用后复用其 canonical，再开九窗均读取 dark / revision=3 |
| 漏广播 | 仅在 QA transport 探针屏蔽目标窗口的 revision delivery，真实窗口保持旧主题；随后真实 focus / show 恢复并调用生产 reload |
| focus 独立追赶 | 将 chat 移到不遮挡 console 的位置，trusted focus、state=visible，reload `2→3`，无伴随 visibilitychange，主题由 dark 追到 light |

首轮矩阵报告：`local/e2e/theme-native/2026-10-13T04-23-43-135Z/report.json`；使用生产 chrome 的复验：`2026-10-13T04-31-37-900Z/report.json`。矩阵本身验证九个入口的主题接线；无 resize handoff 或 assistant identity 时的透明 / 空 fallback 不计为其完整内容功能验收。

### 原生生产消费者成图

- `2026-10-13T04-34-58-296Z/pilot-capture-report.json`：45 张 CGWindow 截图，dark 24 张、light 21 张。覆盖连接页、模型总览、编辑、概览、应用高级、含凭据导出和旧设置可用空态；另补 dark AI 空态三档。
- 实测 CSS viewport 为三档标准尺寸，DPR=2；root overflow=0，dialogOutside=false。表单有内部 scrollbar，底栏可见，原生 titlebar traffic lights 与窗口内容没有遮挡。
- 备份真实原生能力可用，勾选“包含 AI 凭据”并观察密码表单，未提交导出；旧设置 native 空候选可读，未导入或恢复。
- 主宠、聊天 companion、快捷输入窗口已有实际内容截图；透明 / 合成结果与回调独立验证的最终摘要见本报告收尾记录。

## 验收发现与修复

1. AI 概览在 `560×420` 原为约 740px 高，关闭及后续内容越出视口：页面几何增加最大高度，body 承担纵向滚动。长标题又使关闭按钮竖排，补 copy 最小宽度和按钮禁止收缩；没有新增视觉 owner 或 token。
2. companion 菜单 Escape 后 render 丢失入口焦点：按打开来源重新查询并聚焦按钮或舞台。窄窗还会继续被 compact drawer 的 Escape handler 消费，新增 `defaultPrevented` 守卫；回归测试覆盖按钮 / Shift+F10 舞台两入口、宽 / 窄窗，以及重命名 / 删除 dialog 回焦。
3. AI 服务文档链接未接入共享样式，原生深色显示 UA 蓝紫色：改用现有 `pet-ui-link-action`，现有服务预设表单测试补消费断言。

## 门禁与范围

- 样式审阅：完整 import AST、全部 stylesheet 治理分类与 token registry、light / dark canonical key 集合、raw color / alias / 页面重绘负例、adapter 空白名单均保持通过；领域例外与调试面继续有自己的 owner，无新增豁免。
- 2026-10-13 首次默认高并发全量运行遇到 worker 时序失败及重负载 timeout；五个相关文件单独以 2 workers 运行，149 项通过。随后完整 338 文件 / 4287 项通过 / 1 跳过。加入菜单首轮修复后完整 338 文件 / 4289 项通过 / 1 跳过。
- 原 `ops:preferences-e2e` 本轮 packaged / CAS / observe 广播通过，dev-origin 阶段受其他同时运行的 Tauri watcher / 共享 debug binary 干扰提前退出，因此**不记为本轮完整脚本通过**。上述独立 target / 端口的九生产视图矩阵另行完成冷启动、持久化与广播检查。
- 不覆盖正式供应商调用、备份实际恢复、休眠 story / lab 功能开放、无 payload 的编辑器业务、全部平台发布或 DComp；这些不属于本次 UI owner / 主题验收。

## 收尾记录

- 原生最终隔离运行 `local/e2e/theme-native/2026-10-13T04-48-55-527Z/report.json`：15/15 checks passed，覆盖九个生产视图初始化、明暗主题广播、八个二级窗口重开、进程重启、漏 revision、trusted focus 与 trusted visibility 追赶。
- 同目录 `recheck-report.json`：AI 编辑页与概览页在明暗主题和 `1100×760`、`820×620`、`560×420` 均通过，dialog 越界为 0；服务文档链接计算样式为共享 `pet-ui-link-action`。
- `visibility-only-report.json` 通过隔离 QA 故障注入：抑制 focus 后由 trusted `visibilitychange` 单独触发一次 reload 并追平主题；注入只存在于 QA 编排，不改生产逻辑。
- compositor alpha 复核保存在同目录 `alpha-light/capture-report.json` 与 `alpha-dark/capture-report.json`：主窗口 DPR2 为 clear `610873/610644`、translucent `191943/192172`、solid `0`；quick-input dark 为 clear `34836`、translucent `65380`、solid `245384`，light 为 clear `46920`、translucent `53296`、solid `245384`；resize-editor 保持严格透明。
- 工程门禁最终结果：`npm test` 338 files、4292 passed、1 skipped；`npm run build`、`npm run docs:check`、`git diff --check` 均通过。

本次验收将 ZP-2026-0097 及 `.1` 至 `.6` 的可验收范围收口。正式供应商调用、实际备份恢复、休眠 story / lab 功能、无 payload 编辑器业务、全平台发布和 DComp 仍属于明确非目标，不作为本任务阻塞。
