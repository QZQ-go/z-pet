ID: ZP-2026-0158
Kind: feature
Priority: P1
Title: Skill 脚本执行与桌宠自助创作闭环
Owner: qzq
Created: 2026-10-31
Updated: 2026-11-10
Scope: skills, assistant-runtime, authoring, artifacts, packaging
Source: 用户要求基于 Skill 执行与制作链调查形成下一步开发计划
Depends-On: ZP-2026-0152 已交付的 v2 作者组件与契约（首个产品闭环）；ZP-2026-0153 已完成的在线安装服务
Related: docs/KB/decisions/0011-managed-python-distribution.md, docs/tasks/done/ZP-2026-0156-pet-production-skill-convergence.md, docs/tasks/done/ZP-2026-0155-pet-management-cli-v1.md, docs/draft/skill-execution-and-pet-authoring-continuity.md

# Skill 脚本执行与桌宠自助创作闭环

## 当前交接摘要

2026-11-09：M1 和 M2/M3 实现已补齐，进入最终实机验收。Skill 确认卡之前钉住实际脚本、资源与 inputs，确认前重验逐文件身份；每次新确认，不复用历史批准。官方资产同步与工程产物（planning / assets / picture / records / exports）已落地。附件与授权外部图片均走真实作者输入路径；外部图片复用单文件读取审批。当前组件是 0.3.0、固定 commit `a61c90105a6289315da131737739bce9c1d432e3`，消费 `zpet-authoring-config` v1，输出 canonical manifest v3；下文 v2 是历史实施基线。

用户已选择个人 Grsai 路线，限制最多两张验收图。产品路线为原生 Grsai / `gpt-image-2.5-sunburst`，`z-pet-generation-plan` v1 保存完整 prompt、顺序参考图角色、显式参数及总提交/单图尝试上限；native 凭据只通过连接引用读取。生成确认前也钉住参考图片身份。真实两次生成、原生下载/透明归一化/QA/构包及一次单图续作已通过，第三次尝试按额度拒绝；下载中断后按已保存 job ID 恢复，没有重新提交。

浏览器生产聊天入口的生图确认卡现已在 1100×760、820×620、560×420 下复核凭据提示版本；窄屏消息区可滚到确认/取消，固定输入区未遮挡按钮，document 无横向溢出。Grsai 凭据引用绑定到唯一的本机 OpenAI-compatible 连接和指定 Grsai HTTPS 主机，并在确认卡准备、确认消费、执行前重验；含展示卡后切换为 Anthropic 的拒绝回归。macOS arm64 隔离 WebView 的默认宠、新宠外部文件、生成后安装激活与聊天重开四动作回执通过；另从当前源码重建并复制 `.app`，源包及副本的 ad-hoc 深度签名验证、清洁 PATH 离线 Python/Node 构包与 canonical parser 均通过。隔离 app bundle 当前包→无作者资源基线→当前包替换/回退模拟的签名与资源哈希验证也通过，但不代表正式 updater。聊天工作流回执使用 loopback fixture；真实聊天 Provider 已选定 DeepSeek 官方 `deepseek-flash`（原生多模态且支持 function calling），vendor 侧单次真实调用确认同一轮接受图片并返回 tool_call，应用内已在macOS 验收主机隔离 WebView 显式启用视觉能力，真实图片→`authoring_check`→结果续答及冷启动正文显示均通过；仅一个逻辑聊天轮次，重开未新增请求。Windows x64 同版 WebView 的 `suite_package_install` 失败已定位为扩展路径混合分隔符并修复，四动作回执、NSIS 隔离安装与安装版激活通过，见下段。签名 release bundle 的组件/Python 缺失、损坏、版本错配及恢复共 9 项真实 readiness 全部通过，原包资源摘要与签名保持。任务验收完成并转入 done。证据见[验收报告](../../material/reports/ZP-2026-0158-authoring-acceptance-2026-11-09.md)；Mac 范围见[Mac 最终增量报告](../../material/reports/ZP-2026-0158-mac-final-acceptance-2026-11-10.md)。正式 updater、公证和 DComp 不属于本次验收。

2026-11-10 Windows x64（Windows 验收主机）续验：修复 inbox 投递及安装提交对扩展路径混合分隔符的处理，另补原生 Grsai 构包子进程所需的 Windows `SystemRoot`。隔离 WebView 四动作全部通过（默认宠附件制作、新宠外部图片独立制作、聊天重开、既有生成包安装与激活），三笔安装 job 均 committed，工程及包字段有独立断言。NSIS 隔离安装、无系统 Python/Node 的清洁 PATH 构包、checkout 外工作目录运行、真实安装版星灯包安装/显式激活与窗口显示通过。DeepSeek 生产 `stream_impl` 的真实图片 + `view_image` 同轮成功；补充委托路线有一次随机数字误识别，未重试、不记为三路线全过。正式 updater 与 Authenticode 签名不在本任务范围。证据与覆盖边界见[续验报告](../../material/reports/ZP-2026-0158-windows-acceptance-2026-11-10.md)。

## 历史推进记录

2026-11-10（Mac 最终续验）：真实 DeepSeek 图片与应用工具同轮、正文冷启动显示、release bundle readiness 故障矩阵全部通过，Mac 范围完成。补充通用 `--authoring` 实网验收入口；首次 Markdown 显示比对误判已修正并只读重开原会话，没有重发聊天。Windows 安装问题保持原分工，任务仍在 verifying。详见[报告](../../material/reports/ZP-2026-0158-mac-final-acceptance-2026-11-10.md)。

> 日期口径：本轮决策与 Updated 使用会话日期 2026-11-01。以下既有记录及部分报告原标注为 2026-11-02，晚于本轮日期，保留原标注供追溯，实际时间待校核；不以这些日期推断先后，也不作为本轮新增实测。历史待决策和下一步描述由上方当前摘要及 ADR 0011 取代。

2026-11-10（真实聊天 Provider 前置核对）：用户指定 DeepSeek 官方 API 作为 E 的真实聊天 Provider。供应商侧 `deepseek-flash` 为 V4.1-Flash-1017，输入 `text+image` 且支持 function calling；`deepseek-v4-pro` 是纯文本，不适用于本项。本机 `com.qzq.zpet` 已有该连接（preset `deepseek` / `openai-compatible` / `https://api.deepseek.com` / `openai-chat-completions`），凭据位于本机受限文件，默认聊天模型已指向 `deepseek-flash`。以 1 次真实 `chat/completions` 调用核对 vendor 能力：HTTP 200，模型准确描述参考图形象，`finish_reason` 为 `tool_calls` 并返回 1 个 function 调用，usage 618 输入 / 437 输出。同轮 `content` 为空、正文位于 `reasoning_content`，该表现在 tool_call 轮属正常；仓库无 `reasoning_content` 解析代码，纯文本轮正文显示仍需端到端确认。z-pet 侧阻塞点为 `deepseek-flash.supportsVision` 为 `null`：`resolveAiModelRoute` 只认显式 `true`（ZP-2026-0088），未设置时图片轮次在 gateway-preflight 以 `route-vision-disabled` 失败。该探针只证明 vendor 接受图片与工具定义并返回 tool_call，不证明应用内图片轮次、工具结果回传或正文显示；E-192 保持未完成，由用户改为显式支持后自行执行端到端。

2026-11-01：[ZP-2026-0152](../done/ZP-2026-0152-zpet-v2-package-assembly-convergence.md) 构包器与共享契约已落地并验收转入 done（主仓库 `7ab62987` canonical 校验适配 + `npm run build:authoring`；工具仓库 `df739ff`/`bccdefc` 的 `zpet assemble` / v2 validate / doctor / 可选 rembg），跨仓冒烟通过（含真实 canonical 判定与独立投影断言）。C 的组件与契约半边由此可用；C 剩余为主仓库随包分发接线、`skill_run` 官方脚本与资产本体，以及干净发行环境验收（E）。

2026-10-31：用户要求形成开发计划。任务最初位于 proposed，完成源码调查、阶段拆分和依赖评审。

2026-11-01：用户质疑首版限定 JS 的理由。运行环境建议修订为“通用执行不绑定语言，作者脚本优先复用 Python，Node 保留 Pi 与 canonical 包校验”；先做受管 Python 的双平台最小分发验证，再固定组件方案。

2026-11-02：任务转入 doing。切片 A（就绪合同与第一 PR）已实现并通过测试：新增只读应用工具 `authoring_check`（契约 v7），六阶段 readiness（skill / runtime-managed-python / runtime-node / authoring-component / image-input / image-provider）由 `contracts/authoring-readiness.v1.json` 冻结，worker、native、renderer 三层共享同一 fixture；B/C/D 的最小交接拼写已定稿（见“冻结交接”节）。受管 Python 最小分发试验已完成双平台（macOS arm64 + Windows x64）：PBS 3.12.16 固定版本独立目录可行，含 Pillow 后 88 MB（mac）/ 158 MB（win），中文/空格路径、进程回收、离线重跑与下载失败行为全部按预期（[试验报告](../../material/reports/managed-python-minimal-distribution-trial-2026-11-02.md)）。随包 vs 首启下载等发行方式仍待维护者确认，不阻塞 B 的代码推进。

2026-11-02（续）：切片 B 第一阶段落地：新增第 20 个应用工具 `skill_run`（宿主确认卡执行）。native 以 revision 指纹钉住的快照（entrypoint + 显式资源，含中文/空格路径与目录递归、symlink/reparse 拒绝、512 文件 / 128 MiB 预算、拷贝前后源复核 + `run-manifest.json` 哈希清单）在桌宠 `workspace/authoring/` 内执行；runtime 仅接受 app 管理解释器（Node 经 Pi 同源校验解析；Python 在受管交付前如实返回 `managed-python-missing`）；子进程清空环境、进程组回收、超时/取消/存活轮询与 4 MiB 捕获 / 32 KiB 预览与终端工具同规。真实随包 Node 的合成 Skill 端到端（读 JSON、写产物、中文输出）、修订不匹配、symlink、超时、取消与 managed-python-missing 均有 Rust 测试；worker 合同镜像同步。B 剩余：受管 Python 交付（发行方式待维护者确认）与真实执行、copy 后移走原目录 / builtin+import+global / 另一只桌宠矩阵、聊天卡真实 WebView 视觉验收（按 UI workflow）、Windows 实测、工作副本与批准版本关系、同源同步扩展。

2026-11-02（续二）：D 切片的安装查询半边落地：第 21 个只读应用工具 `suite_package_status` 按 operationId 读取既有 install-jobs 事实源（与外部 CLI 同源），只回 status/suiteId/suiteName/assetCount/errorCode/updatedAt，不含 payload 路径与路由证据；committed 携带套组事实、pending 族保持空值、failed 携带错误码，缺 job 返回 `install-job-not-found`，不触发重投。Rust/worker 双侧合同与测试覆盖。

2026-11-02（续三）：B 验收矩阵的 Rust 侧补齐：新增 `skill_run_serves_imported_copies_and_multiple_pet_suites`——copy 导入的 Skill 在 origin 目录被删除后仍从注册表快照成功执行（copy 脱离 origin 的核心语义），且同一注册表以不同 suite 身份各拿到独立的钉住快照（runDirectory 不复用）；再补 `skill_run_executes_global_sources_only_after_discovery_is_enabled`——externalDiscovery 关闭时 global 源对执行工具不可见（skill-not-found），开启后经同一钉住快照路径真实执行成功，builtin/import/global 三来源的 Rust 矩阵至此完整。受管 Python 执行链与 Windows 实测仍未开始。顺带修复 chat_diagnostics 测试 Temp 根目录纳秒碰撞导致的并行 flaky（原子计数器保证唯一）。

2026-11-02（续四）：D 图片侧第一阶段落地（门控放行 + 既有投影复用 + image-input readiness 升 v2 合同，见 D 节注记）；B 的 global 源与多宠矩阵完成（见续三）。

2026-11-02（续五）：D 附件交接落地——第 22 个应用工具 `authoring_attach_image`（凭 storageRef 身份校验、≤8 MiB、原子写 authoring/inputs/、sha256/bytes/mediaType artifact 身份、幂等与冲突拒绝）；Rust 551、worker 150、全量门禁通过。D 节 bullet 1/2/3 全部勾选，剩余：`skill_run` 工作区 inputs、真实 provider 同轮实测（E）。

2026-11-02（续六）：内置制作 Skill 应用适配更新——`tools-app.md` 的安装状态查询、就绪检查、附件交接、受管脚本与作者 workspace 边界全部改为当前真实能力（v2 构包/导出如实标注缺失），Skill 版本升 2 并经 `skills:sync`/`skills:check` 同步到 core+app；E 第一条 bullet 的应用适配半边完成。Rust 552、vitest 5370、build 通过。

2026-11-02（续七）：同源同步扩展落地——`sync-pet-production-skill.mjs` 支持内置 Skill 的 `scripts/`（扩展名白名单、私有路径/大小校验、符号链接拒绝；drift 与未管理冲突沿用既有拒绝规则；core/app/personal 三目标同步、tool 目标不变）。同步测试 18 通过。剩余资产目录与官方脚本本体待 C。

2026-11-02（续八）：D 的 attach→skill_run 端到端集成测试落地——经真实工具分发器（plan + execute_local）把聊天附件交接为 artifact，再用 `skill_run.inputs` 交给真实受管 Node 脚本读取并产出文件，同时断言 `artifactPath` 满足 `inputs` 合同（此前后两者只有各自单测）。这是 E"分离断言"的无 provider 雏形。Rust 553 通过、无编译警告。

2026-11-02（续九）：Windows x64 实测完成——在另一台 Windows 主机（cargo 1.95、VS2022 Build Tools）上解压当前分支、放入官方 Node 24.21.0 Windows 二进制后，`cargo test --lib skill_run` 8/8 真实通过（中文/空格路径、超时/取消、workspace inputs、attach→run 端到端、global/import/多宠）；补 `npm install` + `build:pi` 后 Windows 全量 `cargo test --lib` **561/561 通过**、`npm test` **380/380 文件通过**（首次全量的单个同步用例失败经单文件复跑 18/18 判定为并行偶发）。macOS 对照：cargo 553（差异为 unix 专属用例）、vitest 5371。报告见 `docs/material/reports/skill-run-windows-verification-2026-11-02.md`；未覆盖桌面 GUI 与打包发行形态（归 E）。

2026-11-02（续十）：E 的独立预期断言工具落地——`ops/check-zpet-package.mjs`（+ 4 个单测）用 canonical parser 解析真实 `.zpet` 并对照期望 JSON 做严格子集匹配，输出低敏摘要（身份/版本/素材数/appearanceRef/动作组/路由/gallery/persona/knowledge/字节数）与可读失败路径；本机真实包（7 素材/7 组/8 路由/0.2.3）冒烟通过。该工具是开发/CI 验收入口，不是 0152 拥有的发行构包组件。

2026-11-01（B 受管 Python 交付；日期取本机会话，上方 2026-11-02 标注为既有记录，先后不作推断）：新增构建期锁与准备脚本——`ops/authoring/python-runtime.lock.json`（PBS 3.12.16 / 20261026，mac arm64 `_stripped` 与 win x64 归档，哈希与上游 release 元数据一致；Pillow 13.0.0 双平台 wheel 哈希经 PyPI 发布元数据核对）与 `ops/authoring/prepare-python-runtime.mjs`（`npm run build:python`）+ 8 个单测：缓存与下载均按 sha256 校验、单一归档根与成员/链接逃逸拒绝、预装 wheel（路径校验、许可收集）、剔除 pip/ensurepip 与 `*.pdb`、原子替换且拒绝覆盖非本组件目录、本机可执行时真实 `import PIL` 版本探针。macOS arm64 实测产物：1305 文件 / 69.7 MB（解压后，含 Pillow；pip 与 ensurepip 共剔除 488 文件 / 7.5 MB）。native 新增 `commands/python_runtime.rs`（清单解析、目标平台匹配、版本行校验、symlink 与越界路径拒绝、只读 `fact()`），`skill_run` 改为绝对路径执行受管 Python 并追加 `-E -s -B -X utf8`；`contracts/authoring-readiness.v3.json` 与三层 fixture 同步，`ready` 缺版本判非法。Rust 新增 `skill_run_executes_a_synthetic_skill_with_the_managed_python`（中文资源、邻接模块导入、Pillow 生成并回读 PNG、中文 JSON 产物）与 6 个 `python_runtime` 单测；`cargo test --lib skill_run` 10/10、`authoring` 8/8、`python_runtime` 6/6，worker `app-tools` 152 与 renderer 4 通过。Windows x64 受管 Python 真实执行、打包签名与包体增量仍归 E。
2026-11-01（Windows 实机补测）：受管 Python 与 `build:python` 首次在 Windows x64（Windows 验收主机）真实执行——`python-runtime.json` 为 `x86_64-pc-windows-msvc` / 3.12.16、2577 文件 / 65.6 MB；`cargo test --lib skill_run` 9/9（新增受管 Python 用例含随包 Pillow 生成并回读 PNG、中文与空格路径、邻接模块导入）、`python_runtime` 5/5、`authoring` 8/8、`npm run build` 与 `docs:check` 通过；证据见[报告](../../material/reports/managed-python-windows-verification-2026-11-01.md)。该轮暴露三处只在 Windows 或干净缓存下可见的缺陷并修复：探针按 `\n` 切分使 CRLF 输出被误判为 Pillow 版本不符（直接阻断 `build:python`）、NTFS 目录项顺序打破两条测试断言、`downloadBounded` 的 `redirect: "error"` 使空缓存无法从 GitHub/PyPI 取包（macOS 空缓存同样复现），并把 300 秒总超时改为停滞 120 秒 + 总量 900 秒。`cargo test --lib` 全量在 0154 契约条目并入后于 `f4ec802c` 复跑为 594 passed / 0 failed / 7 ignored（并入前唯一失败即该未提交条目），`npm test` 在该机默认并行度下有 5 秒超时型偶发、逐文件复跑通过；Windows 干净缓存下载与 NSIS 包形态仍未取得通过证据，归 E。
2026-11-01（docs 门禁修正）：`docs:check` 的路径引用检查只豁免 `src-tauri/target`、`src-tauri/binaries` 与 `src-tauri/resources/pi` 这些本机生成产物，漏掉了同样不提交、需 `npm run build:python` 才出现的 `src-tauri/resources/authoring/python`。这使文档引用该目录时，在没跑过构建准备的本机或干净检出上被误报 missing path；现已把该前缀并入 `ops/check-docs-health.mjs` 的生成目录豁免，文档引用保持原样。

历史盘点（原标注 2026-11-02，已被当前摘要取代）：此前把受管 Python 发行选择、0152 构包器交付和 F 图像服务路线列为待输入。现前两项分别已有 ADR 0011 和 0152 的 done 交付，不能继续据此宣称“剩余全部依赖外部输入”。E 的真实 provider 同轮实测与双平台隔离验收仍需要实际连接与发行包；首个产品里程碑仍是干净发行环境里由默认宠用已有图制作 v2 包并安装成功。

原先“先交付就绪检查与通用 Skill 执行，再推进 0152 与图片／安装交接”的安排为历史阶段；当前按 B/C 随包接线 → E 发行验收推进。

后续再接真实图像服务、完整母版、多参考及局部续作。官方组件独立更新保留为后续决策，不阻塞首个闭环，也不自动启用远程代码下载。详尽现状与证据保留在[调查草案](../../draft/skill-execution-and-pet-authoring-continuity.md)，不把旧调查重复抄成已实现架构。

## 冻结交接（切片 A 定稿）

- 工具拼写：就绪检查 `authoring_check`（已实现）；B 的受管执行入口定名 `skill_run`（entrypoint + argv + cwd + runtime，语言无关）；D 的安装状态查询定名 `suite_package_status`（读既有 app-owned job，pending 保留同一 operationId）。C 不新增模型工具（构包经 `skill_run` 执行组件，安装走既有 `suite_package_install`）。
- 身份拼写：runtime 版本 = `phases[].version`；Skill revision = skill 阶段 `fingerprint`（64 hex）；工作区/产物身份 = 既有 `requestId` + `payloadSha256`（inbox 投递）；包版本 = `suite_package_inspect.version`（manifest `metadata.version`）；安装身份 = `suite_package_install.operationId`。
- readiness 合同版本：v1 为 `authoring-readiness.v1.json`；`image-input` 的路由感知状态随 D 升入 v2（2026-11-02）；受管 Python 交付后升入 v3（2026-11-01），`runtime-managed-python` 的 `ready` 必须携带运行时清单版本；作者组件分发接入后当前为 v4（2026-11-04），增加作者组件版本与状态。v1–v3 合同文件保留为历史。

## 产品目标与优先级

| 里程碑 | 用户可以完成 | 判定终点 |
| --- | --- | --- |
| M1：普通 Skill 可执行 | 内置或导入 Skill 使用自身的脚本、JSON 和 assets，在当前桌宠空间产出结果 | copy 导入后原目录移走仍可运行；缺依赖有准确解释；停止与授权有效 |
| M2：已有图片制作新宠（首个可交付版本） | 提供授权透明图及角色想法，生成工程、动作/路由、persona/lore 和版本包，安装为新套组 | 当前 v2 parser 校验通过，安装查询为 committed，图片/行为/角色字段可核实 |
| M3：生成与局部续作 | 通过已配置图像连接按画风生成候选，审阅、选图、仅补单张并导出新版本 | 实际执行完整 prompt/参考图/模型契约，重启可接手工程，已完成素材不被整套重做 |

M1 是基础能力，M2 是首个产品交付目标；M3 完成后本任务才可整体收尾。阶段成果可以独立合并，不能将阶段通过写成整个制作链完成。默认宠和用户新建宠共享能力与权限，不能将创作能力硬绑到小 Z。

## 第一版明确边界

- 通用执行协议不绑定语言，作者脚本优先复用 Python；应用托管解释器与依赖，普通用户无需自行配 PATH。Node 继续用于已有 JS 工具、Pi 和 canonical parser，不为语言统一重写现有正确实现。首版支持范围以双平台验证为准，不承诺任意第三方 Skill 的依赖开箱即用。
- 复用标准 Skill 目录及现有注册表，不强制每份 Skill 新增专有 manifest。运行时需求可用可选元数据补充；entrypoint、参数与实际结果不能靠描述猜测。
- M2 输入为已可使用的透明图片，优先保留原字节；自动抠图、重型本地模型和任意媒体编辑不作为 M2 前置。M3 按选定画风支持必要的图片处理路线。
- 作者工程与版本包遵守[创作工程规范](../../product/桌宠创作工程规范.md)。persona/lore 使用现有公开包字段，研究 sidecar 仍不能直接作为运行时输入。
- 生图配置与凭据、计费动作、持久任务、私有资产、安装由宿主拥有。脚本只能通过已授权工作区和受支持的产物交接访问材料。
- 安装沿 ADR 0010 自动入库，不新增最终安装确认，不自动切宠；需要查看实际效果时使用既有显式激活入口。
- 默认使用 WebView 验收；不重启 Lab 产品路线，不扩展 DComp、插件市场、通用 MCP 平台、任意后台进程或自动远程 Skill 更新。

## 模块归属与现有任务关系

| 工作 | 归属 / 当前入口 | 依赖处理 |
| --- | --- | --- |
| Skill 资源、版本、运行时和执行桥接 | 本任务；src-tauri/src/commands/skills.rs、commands/skills/、commands/assistant/shell.rs、ops/pi/app-tools.mjs | 复用 registry 与当前进程监管，不另建模型循环 |
| v2 作者组件、外部素材组装、版本与校验 | [ZP-2026-0152](../done/ZP-2026-0152-zpet-v2-package-assembly-convergence.md) | 唯一构包实现任务；本任务固定消费合同并接入分发，不再建第二套 builder/schema |
| 图片输入/结果读取与工具共存 | 本任务；src-tauri/src/commands/ai/pi_transport.rs、streaming/、ops/pi/ 和聊天附件链 | M2 必需，可与 runner/构包并行开发 |
| 安装查询与结果归属 | 本任务；commands/install_jobs.rs、commands/assistant/app_tools.rs、src/assistant/assistant-app-tools.ts | 复用[0153](../done/ZP-2026-0153-live-zpet-install-service.md)；不等待或复制[0155](../done/ZP-2026-0155-pet-management-cli-v1.md)的切换/删除能力 |
| 制作方法与应用适配 | 公共 .agents/skills/zpet-character-production/，由同步器生成安装副本 | 实现通过后再更新能力承诺；继续用统一身份 |
| 图像连接、生成计划和持久任务 | 本任务；既有 Hatch task、凭据边界及必要的图像适配 | [0036](../invalid/ZP-2026-0036-pi-provider-credential-productization.md)已于 2026-11-03 归档旧组合范围；OAuth / secure backend 按其触发条件另行立项，不作为本任务前置 |
| 官方组件独立更新 | 本任务之外的后续产品/发行决定 | 与[0112](../done/ZP-2026-0112-desktop-release-and-update-strategy.md)协调；本任务只交付版本兼容基础 |

主仓库拥有宿主安全边界、canonical 包契约和应用分发。z-pet-tool 仍是独立作者工具仓库，renderer/runtime 不直接依赖它。跨仓变更需在各自仓库记录版本与验收；本任务文档不能替另一仓库宣称交付。

## 运行环境决策（2026-11-01 已确认）

维护者已确认 [ADR 0011](../../KB/decisions/0011-managed-python-distribution.md)，其为分发取舍的唯一正文。本任务保存实现与验收进度，不再将随包／首启下载作为待确认阻塞；以下为各切片的执行映射。

| 层次 | 已确认方向 | 本任务归属 |
| --- | --- | --- |
| Skill 作者脚本、工程与图片处理 | 复用 Python 作者组件与锁定的最小依赖 | C 消费 0152 的组件与可选 extra 边界 |
| Skill 资源、授权、进程管理 | 语言无关的 native broker，以独立子进程运行 | B 接入受管 Python 绝对路径与既有监管 |
| Pi、现有 JS 工具与 canonical v2 校验 | 保留 Node/TS，不在 Python 复制包合法性判定 | C 随包接入现有 canonical 校验适配 |
| 普通用户安装 | 版本化 Python 与基础作者组件随应用交付 | B/C 接线，E 验证干净发行环境 |

具体 Python 与依赖版本需在兼容验证后锁定；仓库试验记录只用于候选评估，不等于正式版本选择、Tauri 打包／签名或干净环境验收。预检仍分别报告解释器、作者组件与 provider 状态：受管 Python 已随包交付，未准备运行时（未执行 `npm run build:python`）的构建继续如实报 `missing`。

0152 已将 rembg 拆为可选 extra。C/E 必须验证随包基础依赖、模块加载和已有透明图构包没有重新引入模型栈；Python 产物继续通过版本化文件／结构化结果交给 canonical Node 适配。

## 交付切片

### A. 就绪合同与第一 PR

这是推荐首先开发、可以独立合并的小切片；实现前附一份受管 Python 最小分发试验结果，避免提前锁死运行环境。macOS arm64 试验已完成（2026-11-02），Windows x64 补测不阻塞 B。

- [x] 定义阶段化 readiness：Skill 已发现/可读、runtime 可用、作者组件兼容、图片模型输入能力、provider 配置状态；保持现有 available 的注册语义，另加版本化结果，不静默改变旧调用。
- [x] 在 native 端提供只读检查，模型可按当前阶段查询（暂名 authoring_check 或同等 capability 子入口）；unknown、缺组件、版本不兼容、未配置、阶段不支持明确区分。
- [x] 分别检查受管 Python、随包 Node 和作者组件的实际路径/版本；尚未交付 Python 时如实报告缺失，不在预检中安装。Hatch CLI 只能返回已核实定位信息。不得执行任意 Skill 的自报 healthcheck，不能把 PATH 上任意程序的 --version 视为无副作用只读。
- [x] credentialPresent 只证明配置存在，不代表认证成功、服务可达或生成能力。预检不发送生成请求、不消耗图片额度；认证探测如需要，作为独立显式动作。
- [x] worker、native、renderer 使用同一结果合同与 fixture；未实现的阶段真实返回 unsupported/missing，不伪报 ready。
- [x] 冻结 B/C/D 的最小交接：runtime 版本、Skill revision、工作区/产物身份、包版本、安装 operationId；具体工具拼写在此切片定稿，不提前承诺大量新 API。

历史实现事实（2026-11-02，切片 A/v1）：`authoring_check` 当时为第 19 个应用工具，由 Rust 本地执行；Node 版本来自 runtime manifest，Hatch CLI 按配置或 PATH 做只读定位，合同使用 `authoring-readiness.v1.json`。当前检查已演进到 v4：只读核验随包 Python、Node、固定 v2 assembler 与 canonical validator、图片输入路由及 provider 凭据存在性；历史 v1–v3 fixture 保留用于合同迁移，不代表当前运行状态。

**验收**：无系统 Python/Node、受管解释器缺失、作者组件缺失、版本错配和无生成配置均能准确区分；缺生图服务不阻止已具备其他依赖的图片构包。预检无生成、无秘密正文、无依赖安装；分发试验单独记录，不能伪装成预检。完成后立即推进 B，不能将预检当作项目终点。（切片 A 范围内已按上述实现与测试覆盖；“干净发行环境”整体复验归 E。）

### B. Skill 资源与脚本执行（M1）

2026-11-02 第一阶段已实现 `skill_run` 执行链（快照 + 受管 Node + 监管）；2026-11-01 补齐受管 Python 的构建准备、随包定位、真实执行与 readiness v3（见摘要与历史记录），B 的 Python 侧验收矩阵在 macOS arm64 完成，Windows x64 真实执行归 E。2026-11-02（续）：内置制作 Skill 的应用适配已按 B/D 现状更新——`tools-app.md` 不再教“不要发明 `suite_package_status`”，改为 pending 后用 `suite_package_status(operationId)` 查终态（有界查询、重启后仍可查、不重复提交）；新增就绪检查 `authoring_check`、附件交接 `authoring_attach_image`、受管脚本 `skill_run`（含 `inputs` 只接受 `authoring/inputs/`）的适配说明，并如实标注 v2 构包/导出仍无入口。Skill 版本升 `x-zpet-production-version: 2`，`skills:sync`/`skills:check` 通过（core+app 两侧已同步）。

- [x] 支持按已注册 skillId、revision 和相对路径读取/准备必要资源，包含 scripts、references、JSON、模板与 assets；文本有分页/大小预算，图片经 D 的有界查看入口。
- [x] 由 native 准备保持相对目录结构的资源快照，copy 导入使用导入副本，link/global 源固定本次版本；输出进入当前桌宠作者 workspace，不覆盖 registry 来源。
- [x] entrypoint + argv + cwd + runtime 形成语言无关的显式调用（工具名 `skill_run`，A 已定稿）。native 选择校验过的受管 Python 或已有 Node（两者均为 app 管理绝对路径，Python 缺失/损坏/版本不符分别返回明确错误码，不回退系统解释器）；不依赖裸命令名/PATH，不继承 Pi worker 的凭据环境。各 runtime 共用授权、取消与进程监管。
- [x] 复用任务范围 execute 授权、拒绝、动态降权、超时、输出上限、取消与平台进程监管；读取资源不自动授权执行（每次执行均经确认卡），full 也不解除现有私有目录边界，read-only 任务直接拒绝。
- [x] 版本包含实际脚本及资源 hash；执行前复核身份，处理源文件变化、移除、路径逃逸、内部链接、Windows reparse point 和超大目录。合法顶层 link import 的语义保留（canonicalize 后的顶层目录身份）。
- [x] 按 ADR 0011 准备各平台固定版本的受管 Python 随包资源，提交来源／版本／平台／归档哈希锁与构建准备脚本，接入绝对路径解析和真实执行；缺失／不兼容如实报错，不回退系统解释器。（实现：`ops/authoring/python-runtime.lock.json` 锁定 PBS 3.12.16/20261026 双平台归档哈希与 Pillow 13.0.0 wheel 哈希，来源与哈希经上游 release 元数据核对；`ops/authoring/prepare-python-runtime.mjs`（`npm run build:python`）产出 `src-tauri/resources/authoring/python/` 与 `python-runtime.json`，含归档/成员/链接校验、依赖预装、pip 与 debug symbols 剔除和本机真实导入探针；`commands/python_runtime.rs` 做只读清单解析与绝对路径执行，`skill_run` 以 `-E -s -B -X utf8` 隔离；`tauri.conf.json` 将 `resources/authoring/` 映射为 `authoring/` 资源。）
- [x] 受管 Python 实际交付后再升级 readiness 合同与三层 fixture，使 ready 由已验证的运行时及版本事实支持；预检不安装依赖。（实现：`contracts/authoring-readiness.v3.json`，`ready` 必须携带清单版本，缺版本判非法；Rust `authoring_check` 探针改为读运行时清单，worker 与 renderer 校验同步，v1/v2 保留为历史。）
- [x] 明确可编辑工作副本与批准版本的关系，不宣称同用户 chmod 是隔离。确认前快照绑定实际文件 hash，执行前复核；同用户可编辑副本，修改后该次执行拒绝；每次新确认，不做跨执行批准复用。运行时清单、错误码与真实退出码提供诊断，审计只保留有界摘要。
- [x] 扩展同源同步与检查以支持官方选定脚本/资产；`assets/` 使用有界扩展名白名单、文件/总量限制、链接拒绝与 hash drift 检查，不复制私人适配或凭据，未知同名文件仍拒绝接管。

**验收**：受管 Python 执行合成作者 Skill，读取邻接 JSON/图片并生成实际产物；已有 JS 适配做同合同回归。copy 后移走原目录仍成功；builtin/import/global 与另一只桌宠都验证；取消、拒绝、资源变化、缺依赖和中文/空格路径覆盖。Windows 仍如实说明现有命令权限，不声称增加了 OS 文件沙箱。（既有记录原标注 2026-11-02：Windows x64 实测 `cargo test --lib skill_run` 8/8 通过，含中文/空格路径、超时/取消、inputs 与 attach 端到端；证据见 [报告](../../material/reports/skill-run-windows-verification-2026-11-02.md)。2026-11-01：受管 Python 一侧在 macOS arm64 完成真实验收——合成作者 Skill 读取中文资源、导入邻接 `helper.py`、经随包 Pillow 生成并回读 PNG、写出中文 JSON，`skill_run` 返回 `ok`/`exitCode 0`，资源计数与产物内容由 Rust 测试断言；缺失路径由 `python_runtime` 单测与无运行时环境下的条件断言覆盖。Windows x64 的受管 Python 真实执行已于 2026-11-01 在Windows 验收主机完成：`build:python` 产出 `x86_64-pc-windows-msvc` / 3.12.16 运行时（2577 文件 / 65.6 MB），`cargo test --lib skill_run` 9/9（含受管 Python 真实执行）、`python_runtime` 5/5、`authoring` 8/8，证据见 [Windows 受管 Python 报告](../../material/reports/managed-python-windows-verification-2026-11-01.md)。NSIS 安装包形态、包体增量与离线重跑仍归发行验收 E。）

### C. 可分发作者组件（复用 0152）

依赖状态：0152 的组件与契约已交付并进入 done；以下条目记录 0158 的组件接入范围与已完成项，完整套件安装及正式发行验收仍归 E。

- [x] 消费 0152 已交付的已有透明图 → 当前 v2 包公开装配入口，接入 `skill_run` 官方脚本及资源，验证动作集合、routes、persona/lore 和明确 metadata.version，不强制旧 18 槽。（入口与脚本已接入；使用应用随包 Python 3.12 与 Node 完成真实组装，canonical parser 与 `ops/check-zpet-package.mjs` 均确认素材、动作组、routes、persona/lore 和版本字段；完整套件 `suite_package_select` / 安装终态及正式发行包验收归 E。）
- [x] 输入为作者配置与文件，输出为候选/最终包、机器可读报告和产物身份；检查引用、图片字节、路径、动作与版本，采用原子输出，不覆盖既有版本。（`scripts/assemble.py` 固定本次 `package.zpet` / `package.report.json`，限制配置 64 KiB、单图 8 MiB / 总图 64 MiB、只接受 `inputs/<文件名>`，成功 receipt 提供包 SHA-256 与 bytes；上游原子写且拒绝覆盖。）
- [x] 校验必须复用 canonical parser，并做与应用导入器的 parity；诊断函数或 ZIP 创建不能作为合法判定。提取窄 authoring 入口，不把 offline importer 的私有状态写入 API 带进组件。（适配器只接受固定 app-owned canonical validator 的 `passed`，不暴露跳过校验选项；native 先核验 canonical validator manifest hash。）
- [x] 按 ADR 0011 随包交付 Python 作者组件及构建期锁定的最小依赖，接入 `build:authoring` 产出的 canonical Node 校验适配，通过有界文件／结构化结果交接；无需运行时 checkout、esbuild、Vite、npm install 或 pip 安装，组件不含 rembg／模型栈。（Python 标准库四文件由 `ops/authoring/zpet-tool-v2.lock.json` 锁定 commit / bytes / SHA-256；构建镜像与 manifest 经测试核对。）
- [x] 固定 Python 作者组件的可分发来源、版本与许可证处置；当前来源无 tag / 许可证文件。（用户于 2026-11-04 明确确认按同一维护者自有代码继续接入；按白名单文件和固定 commit 记录在 lock 中。）
- [x] 定义组件/包契约/宿主版本兼容与错误；由主仓库接入分发，工具仓库如需消费则引用固定产物或同源生成结果，不另维护相异 schema。（readiness v4 报告精确 assembler 版本与状态；Skill 只暴露 `zpet-authoring-config` v1 和低敏 receipt；失败由非零退出和稳定 code 表达。）

**验收**：仅用应用托管的解释器/作者组件即可构建并解析 v2，无系统 Python/Node 或源码依赖；好包及悬空 route、错误素材、缺版本/版本冲突等 fixture 与应用行为一致。M2 先保留已合格透明图，缺 rembg 不影响安装基础依赖、模块加载与构包。

### D. 图片与安装交接（M2 的必需前置）

2026-11-02：安装状态查询薄入口 `suite_package_status` 已实现（第 21 个应用工具，只读本地执行）；图片消息与工具共存、附件进入作者工程等图片侧仍未开始。

2026-11-02（图片侧第一阶段已实施）：门控放行落地——`pi_transport.rs::supports_request` 从"`!tools && 无图`"改为按 `supports_image_route` 的路由能力判断（签名加 provider/format，`streaming/mod.rs` 传入归一化路由），图片轮次现在直接创建 assistant 任务并保留应用工具，不再回落普通聊天路由。投影侧复用既有 v6 图片投影（附件元数据校验、data URL 解码、parts 顺序、512 KiB 文本帧 + 图片字节独立预算）与 worker 诊断 elide；取消经任务注册表贯穿；detailed 诊断捕获有 capture-limit 上限不会全量落盘 base64；纯图轮次的任务标题为空串（`begin_task` 接受）。Rust 549 全过（含更新后的门控断言）。`image-input` readiness 已升 v2 合同（`authoring-readiness.v2.json`，三层 fixture 同步切换，v1 保留为历史）：状态跟随 Pi transport 开关（ready/unsupported），`runtime-managed-python` 仍保持 v1 语义。尚未做：真实 provider 下图片 + 应用工具同轮的端到端实测（E 验收）、附件进入作者工程（bullet 2）、vision+tool 组合能力的路线核对（bullet 3）。

- [x] 与 B/C 并行支持图片消息与助理工具共存；既有图片 parts、附件身份、预算、诊断脱敏和取消贯穿 Pi assistant 投影，不能只删除 supports_request 的门控。（证据：门控按路由能力放行；投影复用 v6 图片路径的附件元数据校验/解码/预算，worker 诊断 elide，取消经任务注册表贯穿，detailed 捕获有上限。真实同轮实测归 E。）
- [x] 支持经授权的附件进入作者工程、已生成/已有图片供模型有界查看，返回图片及可核对的 artifact 身份；不能把 base64 图片当文本塞进模型或打开任意私有资产路径。（实现：第 22 个应用工具 `authoring_attach_image`——storageRef 必须锚定 attachmentId 与白名单图片扩展名，读源 ≤8 MiB，原子写 `<workspace>/authoring/inputs/<id>.<ext>`，返回 artifactPath/sha256/bytes/mediaType 身份，同 hash 幂等、不同内容 `artifact-conflict` 不覆盖；不回 base64、只回 workspace 相对路径。只读任务经 semantic side effect 规则拒绝。"有界查看"沿用 bullet 3 的视觉路线能力；`skill_run.inputs` 已将 `authoring/inputs/` artifact 复制进本次确认快照，附件、授权外部图片与已有原生生成槽位均可先交接和审阅，再参与构包。）
- [x] 对实际支持 vision + tool 的路线开启组合能力；不支持的路线明确提示/返回可继续的结果，不静默换模型或丢参考图。区分聊天模型视觉能力与生图模型能力。（证据：native 侧 v6 投影对全部 wire format 接受有界图片 parts 且 `supports_request` 已按路由放行（2026-11-02 门控改动）；renderer `ai-gateway.ts` 的 gateway-preflight 以 `route.vision` 与独立 `model.supportsVision` 两套事实前置判定，图片轮次在无 vision 路线明确以 `route-vision-disabled` 失败并返回可继续结果，不静默换模型或丢图；生图能力仍由 `image-provider` 阶段单独报告，二者未混用。真实 provider 下的组合实测归 E。）
- [x] 新增安装状态查询薄入口（`suite_package_status`），读取既有 app-owned job，并绑定当前实例与已授权 operation 身份；只回必要阶段、结果、错误与 suiteId，不泄露其他宠的私有数据（不含 payload 路径、origin、instance 等路由证据；与外部 CLI 读同一 install-jobs 事实源）。
- [x] 安装 pending 保留同一 operationId，轮询有界（共享每任务 16 次应用工具调用预算，工具描述要求克制轮询）；聊天结束/重启后允许授权用户查原任务结果（job 持久化于 install-jobs，重启后可查终态），不盲重投（缺 job 返回 `install-job-not-found`）。提交成功不表示切宠或视觉效果已经验收。

2026-11-02（附件交接设计定稿，供下一轮实施）：已有基础——聊天附件经 `chat_write_image_attachment_file` 落盘于 AppLocalData/chat/attachments/<session>/<attachmentId>.<ext>，读取侧 `resolve_chat_attachment_read_path` 已有 storageRef 前缀/逃逸校验；`LocalContext.preferences_root` = AppLocalData 根可直接组合该根。定稿：新增第 22 个应用工具 `authoring_attach_image`（native 本地执行，写作者 workspace，无确认卡——与 file tools 同级）——参数 `attachmentId` + `storageRef`（必须以 `chat/attachments/` 开头且文件名 `<attachmentId>.<ext>` 匹配，扩展名限 png/jpeg/webp）；读源 ≤8 MiB，算 SHA-256，原子写 `<workspace>/authoring/inputs/<attachmentId>.<ext>`（已存在同 hash 幂等复用，不同则 `artifact-conflict` 不覆盖）；返回 `{ok,code,attachmentId,artifactPath,sha256,bytes,mediaType}` 作为可核对 artifact 身份，不回 base64、不回绝对路径之外的私有资产。配套：`skill_run` 增加 `inputs`（workspace 相对路径列表，快照时校验在 workspace 内并拷入 run 目录），完成"附件 → 工程 → 脚本消费"的交接；worker 合同、审计 summary（target=attachmentId）、Rust 负例（逃逸/非白名单/超限/冲突）同批交付。"有界查看"限于模型已有视觉路线（bullet 3 证据）与后续轮次把工程图片作为附件注入，本轮不引入工具结果内嵌图片。

2026-11-02（`skill_run` 工作区 inputs 已实施，D 最后一块完成）：`SkillRunRequest.inputs` 仅接受 `authoring/inputs/<文件名>`（≤16 项、≤512 字节、无子路径/逃逸），快照阶段 canonicalize 后必须仍在 pet workspace 内，缺失报 `input-not-found`、越界 `input-out-of-scope`，预算并入既有 512 文件/128 MiB，产物落到 `<runDir>/inputs/` 并进 run-manifest；`HostRequest.skillInputs` 透传（确认卡仍 confirm，命令参数不变），worker 合同同规则校验并新增逃逸/外来路径负例。Rust 552、worker 152 通过。D 节全部 bullet 完成；剩余为 E 的真实 provider 同轮实测与 B 的受管 Python 交付。

**验收**：真实图片 + 至少一次工具调用同轮成功；超大/不支持图片与 tool capability 缺失如实失败；包安装 committed/failed/pending/失联均能区别，状态查询无重复安装。外部 CLI 与内置工具读取同一安装事实。

### E. M2 集成与干净发行验收

2026-11-04：已通过 controller DOM 测试验证 `skill_run` 确认卡展示 Skill/入口/参数/资源/runtime、点击确认后才执行、取消不执行且脱离请求的旧按钮无效（`src/chat/pet-chat-assistant-controller.test.ts`）。本机按发布清单显式 `npm run build:python` 后构建 macOS `.app` 与 DMG，关闭 updater artifact 以避免把签名密钥检查混入布局验收；Tauri ad-hoc 签名 `codesign --verify --deep --strict` 通过、未做 notarization。包内受管 Python target 为 `aarch64-apple-darwin`，CPython/Pillow 许可存在、隔离 PATH 导入成功；组件清单与四个锁定源码 SHA-256 一致。再从包内 Python、Node、组件与 canonical validator 在隔离 PATH 运行 `scripts/assemble.py`，输出 900-byte `.zpet`，receipt 与 canonical 结果均为 passed。包体 `.app` 279 MiB / DMG 112 MiB；缺少同版本基线，未报告增量。此证据仅是 macOS 资源包级验收，不代表安装后真实 UI/inbox/install committed 或正式 updater/notarization 验收；Windows NSIS 仍需 Windows 构建和隔离安装环境。

- [x] 将内置制作 Skill 的应用适配接到 B/C/D，只在 A 的阶段就绪时使用对应能力；创建符合工程规范的当前成品、历史素材与 exports，记录实际输入/输出及版本。
- [x] 用已授权透明图和合成角色资料运行完整路径：看图/设定 → 工程 → 动作与 persona/lore → 当前 v3 包 → parser → 安装 → committed。分别从图片附件和授权外部文件开始。（macOS arm64 四动作 loopback WebView 回执通过，见 `local/verify/zp0158-642f/report.json`；不代表真实 Provider 请求。）
- [x] 使用独立的预期断言检查图片对应、行为路由、persona/lore 清洗后字段和版本，再通过用户已请求的激活验证可见表现；不只依赖模型口头“成功”。（回执通过 canonical parser、source pixels、显式路由、persona/lore 与激活图片检查；验收工具 `ops/check-zpet-package.mjs` 另有独立包断言。）
- [x] 默认宠与新建宠分别验证，并证明安装新宠不会中断原创作者；重开聊天能够定位工程和既有安装结果。（回执验证原作者仍 active、新套组独立 committed、新宠激活保持，以及聊天重开。）
- [x] 用真实聊天 Provider 验证图片输入与至少一次应用工具调用在同一轮成功。（2026-11-10 两条独立路线：macOS 验收主机隔离生产 WebView 显式启用视觉后，DeepSeek 官方 `deepseek-flash` 正确识别图片随机数与图形、调用一次 `authoring_check` 并根据工具结果完成正文，冷启动正文与持久工具身份核对通过，重开无新增请求，见[Mac 最终增量报告](../../material/reports/ZP-2026-0158-mac-final-acceptance-2026-11-10.md)；Windows 当前源码生产 `stream_impl` 在同一任务内依次调用应用工具 `authoring_check` 与 `view_image`，三次请求的应用工具结果、图片投影及像素事实断言全部通过，见[Windows 续验报告](../../material/reports/ZP-2026-0158-windows-acceptance-2026-11-10.md)。补充的委托路线因模型 OCR 误识别失败，未重试，不宣称全部路线通过。）
- [x] macOS Apple Silicon 当前源码 `.app` 的 ad-hoc 签名、副本签名复验、运行时/组件/许可及清洁 PATH 离线构包验收通过；结果见 `local/verify/zp0158-20261110/mac-offline-receipt.json`。
- [x] Windows x64 发行与安装验收：Windows 验收主机的隔离 NSIS 安装、文件布局/许可/组件哈希、checkout 外清洁 PATH 离线构包、随包 Pi runtime 握手及安装版真实窗口显示通过；已有生成包的安装终态 committed 和显式激活通过。见 Windows 续验报告；未执行正式 updater 或 Authenticode 签名验收。
- [x] macOS authoring/Python/Node/canonical validator 资源在隔离 app bundle 当前包 → 无资源基线 → 当前包替换/回退后保持精确哈希一致；各阶段副本的深度签名校验通过，恢复后再次离线 canonical 构包成功。（不等于正式 updater 或用户数据迁移验收。）
- [x] 按当前 macOS Apple Silicon 工作树比较仅移除 authoring 资源的包体：`.app` 增量 119,770,336 bytes，`.dmg` 增量 43,220,735 bytes。
- [x] 对签名 macOS release bundle 做资源缺失/损坏后的实际 readiness 故障注入。（2026-11-10：组件/Python 缺失、损坏、版本错配与恢复共 9 项通过，包内 Node 保持 bundled/ready，原包资源哈希与深度签名不变。临时验收前端调用生产 native broker，不使用 debug checkout 回退。正式 updater/UI 和用户数据迁移不在本轮范围。）

**交付**：用户拿到应用及自己的聊天模型连接，用已有图就能制作并安装新宠。该阶段可以独立交付；联网生图与续作的实现及验收以 F 和对应报告为准，整体收尾仍须满足 Windows 发行与安装验收。

### F. 图像生成与局部续作（M3）

- [x] 首先选定一条普通用户能配置、支持目标画风输入的真实图像服务路线，固定 endpoint/auth/model 能力及依赖；不默认使用开发者 localhost 服务，不以聊天连接能用推导图片生成可用。当前固定 Grsai 公开 HTTPS endpoint 和 sunburst 模型，个人凭据不随应用分发；用户按原生连接配置，预检只报告配置存在，不验证额度。
- [x] 定义版本化生成计划：完整 prompt、模型、按顺序及角色区分的参考图、选定动作/输出、预算与重试范围；正文由 Skill 编排，宿主验证后交给执行器。禁止只传槽位标题或 style 字符串即宣告母版生效。
- [x] 复用可恢复的 app-owned job/status/cancel；生成输出通过受支持 artifact 交接进入工程。适配已有 Hatch 生命周期时明确旧/新计划版本，旧 run 不静默改写。
- [x] 提供候选图审阅、选图和按目标图修复；图片处理依所选路线交付受支持组件，透明图片不重复抠图。只补单图、重做处理或重构包不触发整套重生。
- [x] 凭据留在 native 受控边界；确认/费用沿既有用户授权范围，能力增加或扩大重试范围不得借历史记录自动授权。

**验收**：先用 fixture 验证实际发送的 prompt、参考顺序和模型，再在授权额度内做真实生成；完成图片审阅、构包、安装和一次局部续作。断网、取消、重启、部分成功后继续均保留成果与真实结果，不虚报取消能撤回 provider 已发生的消费。

## 依赖与并行安排

```text
A 就绪/版本/产物合同
  ├─ B Skill 资源与受管运行时 ─┐
  ├─ C 0152 作者组件 ──────────┼─ E 干净发行闭环 M2 ─ F 生成续作 M3
  └─ D 图片与安装结果 ─────────┘
```

B/C/D 在 A 定稿后可并行。B 主要改 native registry/execution；C 主要改构包/构建产物；D 改媒体传输与安装查询。共用 ops/pi/app-tools.mjs、native app-tools.rs 等协议文件指定同一整合负责人，分支提前固定合同与 fixture，避免各写一套。D 可分为图片、安装查询两个小 PR，仍属于同一验收切片。

M2 不等待 OAuth 体系、桌宠管理 CLI 的删除/切换或官方独立更新。后续真正开工时按切片需要拆子任务，不先为全部设想创建空任务；0152 始终拥有构包器实现。

## 验证、风险与回滚

- 代码提交前：定向 Rust/worker/TS 测试、npm test、npm run build、npm run docs:check 与 git diff --check；UI 变化使用仓库 UI workflow，双平台真实 WebView 证据覆盖受影响入口。
- 测试必须区分协议 fixture、真实文件/进程集成和干净安装包端到端；继承调查中的测试结果不等于新增能力已验收。runtime 与 Skill 版本错配、源码缺失、文件名中文/空格、资源替换、取消、安装未知终态均有负例。
- 新执行面、权限及正式分发变化在 PR 说明事实、假设、影响、测试与回滚，由维护者人工确认后合并/发布；本计划不会自动改 Tauri 权限、分支保护或发行配置。
- 回滚优先禁用新增能力/组件并返回明确不支持，保留作者工程、已安装套组、任务及版本包；旧 shell、普通聊天、已有安装接口保持兼容，不回退到直接编辑私有状态或无隔离执行。
- 任意 Skill 依赖、各平台图片库分发、vision + tools 的 provider 差异是实施风险，必须在 A/C/D 的最小真实探针中尽早暴露。M3 真实 provider 未选定前不承诺工期或费用。

## 后续与长期文档回填

官方 Skill/工具独立更新另行决策：需要可信来源、版本兼容、完整性校验、原子替换、回滚和审计；hash/production-sync.json 不等于发布者真实性。沿同一 Skill 身份解决 builtin 优先和受管理版本，不用任意同名全局 Skill 覆盖作为更新机制。更多语言、重型本地模型及广泛第三方依赖管理按真实需求扩展。

实施时同步助理产品说明、工作空间/Pi 架构、authoring pipeline、制作 Skill 应用适配和分发检查；知识/权限边界变化按需要写 ADR。本计划完成以 M1/M2/M3 验收和长期事实回填为准，独立更新不混入当前完成标准。

## 收尾记录

2026-11-10 转入 done。M1（Skill 执行）、M2（已有图片制作并安装新宠）、M3（生成与局部续作）三个里程碑的判定终点均有实机证据；A–F 切片条目全部通过，macOS 与 Windows 的隔离发行形态分别验收。

- 证据：[验收报告](../../material/reports/ZP-2026-0158-authoring-acceptance-2026-11-09.md)（浏览器复核、macOS 与 Windows 前轮过程）、[Mac 最终增量报告](../../material/reports/ZP-2026-0158-mac-final-acceptance-2026-11-10.md)（真实 Provider 正文、release bundle readiness 故障矩阵）、[Windows 续验报告](../../material/reports/ZP-2026-0158-windows-acceptance-2026-11-10.md)（四动作 WebView、NSIS、离线构包、真实 Provider 同轮）；分发取舍见 [ADR 0011](../../KB/decisions/0011-managed-python-distribution.md)。
- 长期结论已回填 [authoring pipeline](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md) 与[助理工作空间](../../architecture/ai/companion-assistant-workspace.done.md)；构包器实现仍由 [ZP-2026-0152](./ZP-2026-0152-zpet-v2-package-assembly-convergence.md) 持有，本任务不复制第二套 builder。
- 非目标与后续：正式 updater、Authenticode 签名、macOS 公证、DComp 和交互式系统文件选择器未纳入验收；官方 Skill/工具独立更新与更多语言按“后续与长期文档回填”另行决策。委托视觉识别路线的一次 OCR 误识别归 [ZP-2026-0159](./ZP-2026-0159-agent-image-reading-and-vision-delegation.md) 范围，不回退本任务已成立的同轮结论。
- 报告中的原始回执、构建日志与隔离包位于 `local/` 下并按报告注明期限保留，本任务只持久保存方法、结论与哈希，不声明临时数据可长期访问。
