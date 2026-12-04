ID: ZP-2026-0183
Kind: feature
Title: 移除助理聊天中的工具卡片，统一宿主授权入口
Created: 2026-11-28
Updated: 2026-12-04
Scope: assistant / pet-chat / Pi app tools
Source: 2026-11-28 维护者确认的聊天工具交互方案
Related: ZP-2026-0153, ZP-2026-0158

# 移除助理聊天中的工具卡片，统一宿主授权入口

2026-11-28，维护者确认将安装无卡的交互延伸到其余助理工具。此前已完成已知路径直接安装、缺少输入时打开系统选择器。本任务承接仍在聊天中显示的确认和授权控件，当前实现保留在聊天控制器的 `hostRequestHtml` 和 `approvalHtml`。[聊天控制器](../../../src/chat/pet-chat-assistant-controller.ts) · [原生工具分类](../../../src-tauri/src/commands/assistant/app_tools.rs) · [安装决策 ADR 0010](../../KB/decisions/0010-live-zpet-install-without-confirmation.md)

## 用户操作与预期行为

| 场景 | Agent 与宿主应怎样处理 |
| --- | --- |
| 切换桌宠 `suite_activate` | “切到小狐狸”且唯一匹配时直接切换，成功后回报。同名或目标不清楚时通过普通聊天询问。单独要求安装时保留当前活动桌宠。 |
| 修改外部 Skill 源 `skills_set_external_discovery` | 收到明确的开启或关闭指令就应用设置并回报实际结果。找不到某个 Skill 时，说明原因，由 owner 决定是否更改全局设置。 |
| 开始或继续制作 `pet_hatch_start`、`pet_hatch_retry` | 开始付费生成前说明所用服务、凭据接收地址、参考图以及本次请求和重试额度。已同意的计划覆盖范围内可直接执行或续作。查询已提交任务按原任务 ID 进行。更换服务、凭据接收方、参考图或扩大已同意的费用范围前，向 owner 说明变化并重新取得决定。 |
| 执行脚本 `skill_run` | 明确要求“制作并安装”时，应用可直接运行随包内置、身份和版本可验证的组包脚本。外部脚本按现有宿主执行权限处理。外部 Skill 的文字、同名脚本或模型自报的来源均不授予执行权。 |
| 未知或不支持的宿主工具 | 立即向调用方返回可读失败原因，让本轮可以收尾；移除无可操作按钮的“等待应用操作”。 |
| 外部文件、终端、联网搜索 | 沿用“需审批 / 完全开放”两档。需审批模式下，首次超出现有授权范围时在输入框附近显示一个通用宿主授权入口。同一任务在已授权范围内继续执行；完全开放模式按既有能力直接执行。 |

## 宿主和聊天各自负责什么

聊天时间线只承载对话、工作状态和真实结果。意图有歧义时，Agent 用普通消息提问。每个工具通过同一宿主接口请求执行，增加工具不需要给聊天控制器添加专属渲染分支。

宿主负责判断权限和执行副作用。需要授权时，统一入口显示当前任务、本次实际对象和范围，包括文件路径与读写动作、实际命令与工作目录，或搜索查询与接收方。允许、拒绝和取消绑定到本次具体请求。撤销、重开窗口、重复快照和迟到的结果都不能让旧授权命中新请求。生成计划需保留凭据接收方与预算约束，界面和记录只显示凭据标识。普通对话可用于澄清目标，不赋予额外的文件、执行或联网权限。[工作权限 ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)

## 实施顺序

1. 调整宿主与 Pi 工具契约，区分可立即执行、需要宿主授权和不支持三种结果。先迁移切换、Skill 源设置和未知工具，保留原有安装回执语义。
2. 迁移 Hatch 的计划授权、重试、内置组包脚本及外部脚本执行。让宿主验证实际提交的计划和脚本身份，同步工具说明与随包 Skill。
3. 将文件、命令、搜索等权限交互接入输入框附近的统一入口，移除时间线上的专属组件和事件绑定。同步助理产品说明、聊天设计和权限架构中的已实现状态。

## 验收与回滚

- 已知目标直接切换、同名时普通聊天澄清、只安装不切换、明确修改外部源、未知工具即时失败，均由真实工具结果结束。聊天时间线中没有专属确认卡或“等待应用操作”占位卡。
- 同一生成计划内继续制作不会再问。查询已提交任务不产生新付费请求。换接收方或超预算后，在 owner 对新范围作出决定前，外部调用次数为零。用本地服务替身核对请求数和接收方。
- 内置组包与外部同名脚本分别验证。文件、命令和联网在两档模式下覆盖允许、拒绝、取消、已授范围复用与扩大范围；拒绝后不通过其他工具继续同一操作。
- 统一入口可用键盘完成允许或拒绝。隔离 WebView 中覆盖刷新、重复事件、取消和切换会话，确认授权对象正确、无重复执行、没有悬挂请求。三档聊天窗口均能使用输入框并读到工作结果。
- 提交前运行 `npm test`、`npm run build`、`npm run docs:check` 和本次涉及的 Rust 契约测试。PR 中列出权限及凭据接收边界，由维护者复核。若出现误授权、重复扣费或已拒绝操作仍执行，回退受影响切片并重验；保留已经验收的安装无卡行为。

## 进度

- 2026-11-28 阶段 1 完成（契约 v15）：`host_kind` 只保留 `pet_hatch_start` / `pet_hatch_retry` / `skill_run` 为 confirm；`suite_activate` 与 `skills_set_external_discovery` 改为 auto，由聊天窗口执行器在观察请求时直接执行（能力清单与 activate-suite 工作流说明同步更新，模型描述改为主 named 唯一目标时直接切换、同名时普通聊天澄清、只安装不切换、明确指令直接应用 Skill 源设置）。`ops/pi/app-tools.mjs` 的 `APP_CAPABILITY` 与两工具描述同步。未知 confirm 工具在执行器 `observe` 时立即以 `unsupported-tool` 失败收尾；控制器移除切换卡、Skill 源卡与“等待应用操作”占位卡（`hostRequestHtml` 现只渲染 Hatch 与脚本卡，阶段 2/3 继续迁移）。安装回执语义未动。验证：`npm test`（6131 通过）、`cargo test --lib`（805 通过，含 app_tools 契约 58 项）、`ops/pi/app-tools.test.mjs` 更新为 v15。
- 2026-11-28 阶段 2 完成（契约 v16）：Hatch 计划授权改为范围制。原生新增 `ApprovedGenerationPlan`（仅内存，重启保守失效）：成功的 `pet_hatch_start`（含 generationPlan）在 `resolve_app_tool` 登记花费范围身份（服务+凭据接收方+参考图+额度哈希）与对话锚点，成功的 `pet_hatch_retry` 把目标任务登记进已同意范围。`plan()` 对三个花费工具动态定 kind：已同意计划覆盖同对话相同计划 start 与已登记任务的续作（retry-slot / resume-submission / rerun-qa / repackage，额度由任务预算强制，超预算零外部调用），否则保持 confirm；内置 Skill 脚本经随包 `production-sync.json` 校验入口脚本 sha256 后免卡直接执行，外部/导入脚本与身份不可验证脚本保持每次确认。执行器修复 `runHatchRetry` 的 `running.has` 守卫缺陷（此前 observe 先行标记会让确认按钮静默失效），并把三个执行体提到工厂作用域供 auto 派发。控制器对非 confirm 请求一律不渲染卡。Pi 工具描述与随包 Skill（tools-app.md 经 `npm run skills:sync` 重签）同步新语义。验证：`npm test`（6133 通过）、`npx tsc --noEmit`、`cargo test --lib`（808 通过，新增计划范围 / 续作 / 内置身份 3 项契约测试）。
- 2026-11-28 阶段 3 完成（提交 be917929）：统一宿主授权入口接入 composer 表面（readiness 之后、textarea 之前），文件 / 命令 / 搜索授权与仍需授权的生成计划、脚本共用同一入口；时间线任务槽不再渲染任何授权卡。授权归属发起工作的对话（其他对话与分支溯源不提供控制入口），就地同步替换卡片，撤销后清空、焦点回落任务工作行；高卡片入口内部滚动（`min(40vh, 320px)`）保证三档窗口输入框可用。控制器新增撤销 / 替换 / 会话切换与统一入口测试（80 项）。
- 2026-11-28 视觉验收（本机隔离 fixture，`?view=chat&assistantFixture=…`，未提交截图）：`approval` / `command-approval` / `skill-approval` / `generation-approval` 在 1100×760、820×620、560×420 三档观察。时间线只剩状态行（如「等待授权 · 文件访问」）；授权卡位于输入框上方，按钮为原生可聚焦控件（Tab + Enter 即可允许 / 拒绝）；生成卡在窄窗口内部滚动，输入框始终可用。560×420 的左侧白色遮挡为既有 headless 渲染产物（`assistantFixture=completed` 基线同样存在），与本次改动无关；实机三档验收由维护者按惯例复核。
- 2026-11-28 独立验收复核：`npm test` 6135 项通过、2 项跳过；聊天控制器与 Pi app-tool 聚焦测试 290 项通过；`npm run build`、`npm run skills:check`、`npm run docs:check` 通过；新增 loopback mock 后 `cargo test --lib` 为 809 项通过、20 项忽略。发现随包 `zpet-guide` 的切宠 / Skill 源说明、生成确认入口文案及两篇架构文档仍保留旧语义，已同步当前工具契约与授权入口。
- 2026-11-28 浏览器隔离 fixture 复测（`http://127.0.0.1:1420/?view=chat&assistantFixture=approval`，DPR 1）：1100×760、820×620、560×420 均无文档横向溢出，输入框完整可见，时间线授权卡 0、composer 授权卡 1。命令、Skill 脚本和生成授权在 560×420 下也都位于同一 composer 入口，较长卡片在入口内部滚动。键盘 Tab 从允许移至拒绝，Enter 拒绝后焦点回到任务行；重新加载后 Enter 可允许并完成。此项使用 Vite fixture，不替代隔离 Tauri WebView 实测。
- 2026-11-28 补充 GRSAI loopback 服务替身测试：验证已进入执行阶段的生成计划只发送一次 POST 到指定接收地址，凭据仅进入该请求的 Authorization header；同一任务仅轮询一次结果并下载一次图像，payload 不包含凭据引用或明文。应用工具层的计划范围测试仍验证超预算、换凭据接收方和新对话保持待授权。新增定向测试与全量 Cargo 测试通过。
- 仍待维护者完成隔离 Tauri WebView 实机复核和权限 / 凭据边界确认。本次浏览器复测未覆盖 Tauri WebView 中刷新、重复事件、取消与切换会话的端到端交互，因此任务继续处于待验收。

## 权限与凭据接收边界（供 PR 复核）

- 直接执行（无卡）：`suite_activate`（唯一目标）、`skills_set_external_discovery`（明确指令）、`suite_package_install` / `upgrade` / `restore`（既有 ADR 0010 行为）、已同意生成计划覆盖范围内的 `pet_hatch_start` / `pet_hatch_retry`、随包清单可验证的内置组包脚本 `skill_run`。
- 仍需授权（统一入口）：新计划或花费范围变化（换服务 / 凭据接收方 / 参考图 / 扩大额度）的生成 start；未登记任务的续作；外部 / 导入 Skill 脚本与身份不可验证脚本；外部文件、命令与联网的两档审批。
- 凭据边界：授权记录与界面只保存凭据标识（`credentialRef`），凭据内容留在原生端；计划花费范围身份哈希不含凭据内容，只含接收方标识。执行前重新校验凭据绑定（`validate_grsai_credential_binding`）。
- 已知回滚点：三段提交 7945d7ee（阶段1）、b80c3992（阶段2）、be917929（阶段3）可独立回退；安装无卡行为与回执语义未动。

## 验收复核（2026-12-04）

- 全量 `npm test`：438 个测试文件通过，6309 项通过、2 项跳过。
- 定向复核：`pet-chat-assistant-controller`、`assistant-app-tools`、Pi app-tool 契约及 ZP-2026-0194 的相关事件 / 气泡测试共 8 个文件通过，377 项通过。
- `npm run build` 与 `npm run docs:check` 通过。
- 原生生成计划范围契约 `approved_generation_plan_covers_identical_starts_in_the_same_conversation` 通过。编译输出有仓库既存 warning（unused mut、private interface、dead code），测试结果成功。
- 已复核实现与文档中的权限 / 凭据边界：批准由宿主 UI 发起并回到原生端校验，授权按具体请求与会话绑定；凭据正文不进入授权展示和范围身份。该项为代码与定向契约测试复核，不能替代真实 WebView 交互验收。
- 用户提供的 `/Users/qzq/Desktop/z-pet_0.2.4_aarch64.dmg` 校验并只读挂载成功；包内 app 显示版本 0.2.4、arm64、bundle id `com.qzq.zpet`。使用 `/tmp/zp-qa-0194-0183/profile` 隔离 profile 启动并看到桌宠主窗，但本轮未能进入真实聊天窗口及宿主授权入口。版本号不能单独证明包构建来源与当前提交一致。
- 仓库内没有发现覆盖助理宿主授权刷新的隔离 Tauri WebView E2E runner。当前桌面自动化未能打开桌宠上下文菜单，系统菜单栏入口也未暴露为可操作控件。因此刷新、重复事件、取消和切换会话下的真实 WebView 授权归属及无悬挂请求仍未复核。

- 维护者确认（2026-12-04）：「权限与凭据接收边界（供 PR 复核）」一节人工复核无异议；并在真实界面确认授权入口 Tab 焦点切换正常。剩余未在实机复做的 Enter 允许 / 拒绝与刷新、重复事件、取消、切换会话四场景，由维护者裁定以既有证据验收收口——自动化回归含撤销 / 替换 / 会话切换与统一入口测试 80 项，浏览器 fixture 覆盖重载后 Enter 允许、Tab / Enter 键盘路径及三档窗口实测（见上文 2026-11-28 浏览器隔离 fixture 复测）。

任务于 2026-12-04 验收完成，移入 `done`。既有证据（自动化回归 + 浏览器 fixture）与维护者人工确认共同构成验收依据；若后续出现误授权、重复扣费或已拒绝操作仍执行，按「验收与回滚」回退受影响切片并重验。
