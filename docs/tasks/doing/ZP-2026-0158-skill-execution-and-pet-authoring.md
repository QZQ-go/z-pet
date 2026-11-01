ID: ZP-2026-0158
Kind: feature
Priority: P1
Title: Skill 脚本执行与桌宠自助创作闭环
Owner: qzq
Created: 2026-10-31
Updated: 2026-11-02
Scope: skills, assistant-runtime, authoring, artifacts, packaging
Source: 用户要求基于 Skill 执行与制作链调查形成下一步开发计划
Depends-On: ZP-2026-0152 的 v2 作者组件切片（首个产品闭环）；ZP-2026-0153 已完成的在线安装服务
Related: docs/tasks/done/ZP-2026-0156-pet-production-skill-convergence.md, docs/tasks/ready/ZP-2026-0155-pet-management-cli-v1.md, docs/draft/skill-execution-and-pet-authoring-continuity.md

# Skill 脚本执行与桌宠自助创作闭环

## 当前交接摘要

2026-11-01：[ZP-2026-0152](../done/ZP-2026-0152-zpet-v2-package-assembly-convergence.md) 构包器与共享契约已落地并转入 doing（主仓库 `7ab62987` canonical 校验适配 + `npm run build:authoring`；工具仓库 `df739ff`/`bccdefc` 的 `zpet assemble` / v2 validate / doctor / 可选 rembg），跨仓冒烟通过（含真实 canonical 判定与独立投影断言）。C 的组件与契约半边由此可用；C 剩余为主仓库分发接线（受管 Python 发行决策、组件随包/首启下载、`skill_run` 官方脚本与资产本体）与干净发行环境验收（E），维持上文"下一步"盘点中的 ①② 决策项不变。

2026-10-31：用户要求形成开发计划。任务最初位于 proposed，完成源码调查、阶段拆分和依赖评审。

2026-11-01：用户质疑首版限定 JS 的理由。运行环境建议修订为“通用执行不绑定语言，作者脚本优先复用 Python，Node 保留 Pi 与 canonical 包校验”；先做受管 Python 的双平台最小分发验证，再固定组件方案。

2026-11-02：任务转入 doing。切片 A（就绪合同与第一 PR）已实现并通过测试：新增只读应用工具 `authoring_check`（契约 v7），六阶段 readiness（skill / runtime-managed-python / runtime-node / authoring-component / image-input / image-provider）由 `contracts/authoring-readiness.v1.json` 冻结，worker、native、renderer 三层共享同一 fixture；B/C/D 的最小交接拼写已定稿（见“冻结交接”节）。受管 Python 最小分发试验已完成双平台（macOS arm64 + Windows x64/QZQ-BRO）：PBS 3.12.16 固定版本独立目录可行，含 Pillow 后 88 MB（mac）/ 158 MB（win），中文/空格路径、进程回收、离线重跑与下载失败行为全部按预期（[试验报告](../../material/reports/managed-python-minimal-distribution-trial-2026-11-02.md)）。随包 vs 首启下载等发行方式仍待维护者确认，不阻塞 B 的代码推进。

2026-11-02（续）：切片 B 第一阶段落地：新增第 20 个应用工具 `skill_run`（宿主确认卡执行）。native 以 revision 指纹钉住的快照（entrypoint + 显式资源，含中文/空格路径与目录递归、symlink/reparse 拒绝、512 文件 / 128 MiB 预算、拷贝前后源复核 + `run-manifest.json` 哈希清单）在桌宠 `workspace/authoring/` 内执行；runtime 仅接受 app 管理解释器（Node 经 Pi 同源校验解析；Python 在受管交付前如实返回 `managed-python-missing`）；子进程清空环境、进程组回收、超时/取消/存活轮询与 4 MiB 捕获 / 32 KiB 预览与终端工具同规。真实随包 Node 的合成 Skill 端到端（读 JSON、写产物、中文输出）、修订不匹配、symlink、超时、取消与 managed-python-missing 均有 Rust 测试；worker 合同镜像同步。B 剩余：受管 Python 交付（发行方式待维护者确认）与真实执行、copy 后移走原目录 / builtin+import+global / 另一只桌宠矩阵、聊天卡真实 WebView 视觉验收（按 UI workflow）、Windows 实测、工作副本与批准版本关系、同源同步扩展。

2026-11-02（续二）：D 切片的安装查询半边落地：第 21 个只读应用工具 `suite_package_status` 按 operationId 读取既有 install-jobs 事实源（与外部 CLI 同源），只回 status/suiteId/suiteName/assetCount/errorCode/updatedAt，不含 payload 路径与路由证据；committed 携带套组事实、pending 族保持空值、failed 携带错误码，缺 job 返回 `install-job-not-found`，不触发重投。Rust/worker 双侧合同与测试覆盖。

2026-11-02（续三）：B 验收矩阵的 Rust 侧补齐：新增 `skill_run_serves_imported_copies_and_multiple_pet_suites`——copy 导入的 Skill 在 origin 目录被删除后仍从注册表快照成功执行（copy 脱离 origin 的核心语义），且同一注册表以不同 suite 身份各拿到独立的钉住快照（runDirectory 不复用）；再补 `skill_run_executes_global_sources_only_after_discovery_is_enabled`——externalDiscovery 关闭时 global 源对执行工具不可见（skill-not-found），开启后经同一钉住快照路径真实执行成功，builtin/import/global 三来源的 Rust 矩阵至此完整。受管 Python 执行链与 Windows 实测仍未开始。顺带修复 chat_diagnostics 测试 Temp 根目录纳秒碰撞导致的并行 flaky（原子计数器保证唯一）。

2026-11-02（续四）：D 图片侧第一阶段落地（门控放行 + 既有投影复用 + image-input readiness 升 v2 合同，见 D 节注记）；B 的 global 源与多宠矩阵完成（见续三）。

2026-11-02（续五）：D 附件交接落地——第 22 个应用工具 `authoring_attach_image`（凭 storageRef 身份校验、≤8 MiB、原子写 authoring/inputs/、sha256/bytes/mediaType artifact 身份、幂等与冲突拒绝）；Rust 551、worker 150、全量门禁通过。D 节 bullet 1/2/3 全部勾选，剩余：`skill_run` 工作区 inputs、真实 provider 同轮实测（E）。

2026-11-02（续六）：内置制作 Skill 应用适配更新——`tools-app.md` 的安装状态查询、就绪检查、附件交接、受管脚本与作者 workspace 边界全部改为当前真实能力（v2 构包/导出如实标注缺失），Skill 版本升 2 并经 `skills:sync`/`skills:check` 同步到 core+app；E 第一条 bullet 的应用适配半边完成。Rust 552、vitest 5370、build 通过。

2026-11-02（续七）：同源同步扩展落地——`sync-pet-production-skill.mjs` 支持内置 Skill 的 `scripts/`（扩展名白名单、私有路径/大小校验、符号链接拒绝；drift 与未管理冲突沿用既有拒绝规则；core/app/personal 三目标同步、tool 目标不变）。同步测试 18 通过。剩余资产目录与官方脚本本体待 C。

2026-11-02（续八）：D 的 attach→skill_run 端到端集成测试落地——经真实工具分发器（plan + execute_local）把聊天附件交接为 artifact，再用 `skill_run.inputs` 交给真实受管 Node 脚本读取并产出文件，同时断言 `artifactPath` 满足 `inputs` 合同（此前后两者只有各自单测）。这是 E"分离断言"的无 provider 雏形。Rust 553 通过、无编译警告。

2026-11-02（续九）：Windows x64 实测完成——在 QZQ-BRO（cargo 1.95、VS2022 Build Tools）上解压当前分支、放入官方 Node 24.21.0 Windows 二进制后，`cargo test --lib skill_run` 8/8 真实通过（中文/空格路径、超时/取消、workspace inputs、attach→run 端到端、global/import/多宠）；补 `npm install` + `build:pi` 后 Windows 全量 `cargo test --lib` **561/561 通过**、`npm test` **380/380 文件通过**（首次全量的单个同步用例失败经单文件复跑 18/18 判定为并行偶发）。macOS 对照：cargo 553（差异为 unix 专属用例）、vitest 5371。报告见 `docs/material/reports/skill-run-windows-verification-2026-11-02.md`；未覆盖桌面 GUI 与打包发行形态（归 E）。

2026-11-02（续十）：E 的独立预期断言工具落地——`ops/check-zpet-package.mjs`（+ 4 个单测）用 canonical parser 解析真实 `.zpet` 并对照期望 JSON 做严格子集匹配，输出低敏摘要（身份/版本/素材数/appearanceRef/动作组/路由/gallery/persona/knowledge/字节数）与可读失败路径；本机真实包（7 素材/7 组/8 路由/0.2.3）冒烟通过。该工具是开发/CI 验收入口，不是 0152 拥有的发行构包组件。

下一步（2026-11-02 盘点）：可独立推进的代码工作已全部交付（A、D 完成；B 除受管 Python/批准复用/资产外完成）。剩余全部依赖外部输入，需维护者决定其一即可继续：①B 受管 Python 发行方式（随包 / 首启下载 / 暂缓并把该项标外部阻塞）；②C 构包器归属任务 ZP-2026-0152 仍为 proposed——如同意启动，本会话可按 0152 实现纯 Node 构包器 + 窄 canonical 校验适配，再回填 0158 的 C 与 E；③F 图像服务路线（可继续暂缓，M2 不依赖联网生图）。E 的真实 provider 同轮实测与双平台隔离验收需要在有实际额度与发行包的环境执行。首个产品里程碑仍是干净发行环境里由默认宠用已有透明图制作 v2 包并安装成功。

推荐下一步先交付“就绪检查 + 通用 Skill 资源执行”，同时推进 ZP-2026-0152 的可分发构包器和本计划的图片/安装交接。

后续再接真实图像服务、完整母版、多参考及局部续作。官方组件独立更新保留为后续决策，不阻塞首个闭环，也不自动启用远程代码下载。详尽现状与证据保留在[调查草案](../../draft/skill-execution-and-pet-authoring-continuity.md)，不把旧调查重复抄成已实现架构。

## 冻结交接（切片 A 定稿）

- 工具拼写：就绪检查 `authoring_check`（已实现）；B 的受管执行入口定名 `skill_run`（entrypoint + argv + cwd + runtime，语言无关）；D 的安装状态查询定名 `suite_package_status`（读既有 app-owned job，pending 保留同一 operationId）。C 不新增模型工具（构包经 `skill_run` 执行组件，安装走既有 `suite_package_install`）。
- 身份拼写：runtime 版本 = `phases[].version`；Skill revision = skill 阶段 `fingerprint`（64 hex）；工作区/产物身份 = 既有 `requestId` + `payloadSha256`（inbox 投递）；包版本 = `suite_package_inspect.version`（manifest `metadata.version`）；安装身份 = `suite_package_install.operationId`。
- readiness 合同版本：v1 为 `authoring-readiness.v1.json`；`image-input` 的路由感知状态已随 D 升入 `authoring-readiness.v2.json`（2026-11-02），`runtime-managed-python` 的 `ready` 仍留给受管 Python 交付切片的下一合同版本，不在当前校验里放行。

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
| 安装查询与结果归属 | 本任务；commands/install_jobs.rs、commands/assistant/app_tools.rs、src/assistant/assistant-app-tools.ts | 复用[0153](../done/ZP-2026-0153-live-zpet-install-service.md)；不等待或复制[0155](../ready/ZP-2026-0155-pet-management-cli-v1.md)的切换/删除能力 |
| 制作方法与应用适配 | 公共 .agents/skills/zpet-character-production/，由同步器生成安装副本 | 实现通过后再更新能力承诺；继续用统一身份 |
| 图像连接、生成计划和持久任务 | 本任务；既有 Hatch task、凭据边界及必要的图像适配 | 不将[0036](../doing/ZP-2026-0036-pi-provider-credential-productization.md)的 OAuth/secure backend 全部作为前置 |
| 官方组件独立更新 | 本任务之外的后续产品/发行决定 | 与[0112](../done/ZP-2026-0112-desktop-release-and-update-strategy.md)协调；本任务只交付版本兼容基础 |

主仓库拥有宿主安全边界、canonical 包契约和应用分发。z-pet-tool 仍是独立作者工具仓库，renderer/runtime 不直接依赖它。跨仓变更需在各自仓库记录版本与验收；本任务文档不能替另一仓库宣称交付。

## 运行环境取舍（2026-11-01 修订建议）

选择 JS 的原始理由是本应用已经分发 Node，包解析规则又在 TypeScript 中，可以少交付一种解释器。它是首批成本判断，不是 Python 难安装或不适合制作脚本的结论。现有 z-pet-tool 已使用 Python、Pillow、httpx 与 rembg；把作者工作流全部改写成 JS 会新增迁移和双份维护成本。

| 层次 | 当前建议 | 依据与限制 |
| --- | --- | --- |
| Skill 作者脚本、工程与图片处理 | 优先 Python | 复用现有工具；解释器、必要库与重型模型分别管理 |
| Skill 资源、授权、进程管理 | 与语言无关的 native broker | 同一资源/参数/结果合同，runtime 由宿主解析；换语言不增加权限 |
| Pi、现有 JS 工具与 canonical v2 校验 | 保留 Node/TS | 已有实现继续复用，Python 不维护另一份成功判定规则 |
| 普通用户安装 | 应用托管版本化环境 | 不要求用户装系统 Python；随包或受管组件的具体方式经验证后确定 |

“Python 容易安装”不等于用户已经有兼容版本和所有依赖。解释器、基础作者依赖、rembg/模型与 provider 配置应分别报告；Python venv 解决依赖隔离，不替代现有 OS/任务权限边界。系统解释器只作为显式的开发/高级覆盖，不能掩盖默认产品分发缺失。

先做小规模验证：在 macOS arm64、Windows x64 上用固定版本的受管 Python 执行一个读取图片并生成文件的作者脚本，测试实际所需库、中文路径、进程回收和离线重跑，记录安装体积、耗时、许可与下载失败行为。随包 Python、受管独立发行及 uv 辅助管理均是候选，本计划不指定某项已获采用。版本应满足工具当前声明并验证 wheel 可用性，不盲选最新 Python。

M2 不依赖抠图：现有工具的 rembg 是基础依赖，需要评估拆为可选 extra 并避免模块导入时强制加载。只排除运行步骤而仍安装整套依赖，不能算完成轻量组件拆分。Python 负责作者工作后，以版本化文件/结构化结果交给应用分发的 canonical 校验适配；该适配通过 Node 执行现有 parser，不要求作者知道源码目录或直接访问私有状态。

## 交付切片

### A. 就绪合同与第一 PR

这是推荐首先开发、可以独立合并的小切片；实现前附一份受管 Python 最小分发试验结果，避免提前锁死运行环境。macOS arm64 试验已完成（2026-11-02），Windows x64 补测不阻塞 B。

- [x] 定义阶段化 readiness：Skill 已发现/可读、runtime 可用、作者组件兼容、图片模型输入能力、provider 配置状态；保持现有 available 的注册语义，另加版本化结果，不静默改变旧调用。
- [x] 在 native 端提供只读检查，模型可按当前阶段查询（暂名 authoring_check 或同等 capability 子入口）；unknown、缺组件、版本不兼容、未配置、阶段不支持明确区分。
- [x] 分别检查受管 Python、随包 Node 和作者组件的实际路径/版本；尚未交付 Python 时如实报告缺失，不在预检中安装。Hatch CLI 只能返回已核实定位信息。不得执行任意 Skill 的自报 healthcheck，不能把 PATH 上任意程序的 --version 视为无副作用只读。
- [x] credentialPresent 只证明配置存在，不代表认证成功、服务可达或生成能力。预检不发送生成请求、不消耗图片额度；认证探测如需要，作为独立显式动作。
- [x] worker、native、renderer 使用同一结果合同与 fixture；未实现的阶段真实返回 unsupported/missing，不伪报 ready。
- [x] 冻结 B/C/D 的最小交接：runtime 版本、Skill revision、工作区/产物身份、包版本、安装 operationId；具体工具拼写在此切片定稿，不提前承诺大量新 API。

实现事实：`authoring_check` 为第 19 个应用工具（契约 v7），由 Rust `assistant/app_tools/authoring.rs` 本地执行；随包 Node 版本来自 runtime manifest 只读解析（不 spawn），hatch 组件按 `ZPET_HATCH_COMMAND`/PATH 的核实存在性报告，provider 存在性走 `ai_credential_ref_present`（新增只读路径，不创建凭据目录）。共享契约与 fixture 在 `contracts/authoring-readiness.v1.json`，三层测试：Rust（app_tools/pi_runtime/hatch_tasks/credentials 定向测试）、worker（`ops/pi/app-tools.test.mjs` fixture 矩阵）、renderer（`src/assistant/authoring-readiness.test.ts`）。分发试验单独记录，未混入预检。

**验收**：无系统 Python/Node、受管解释器缺失、作者组件缺失、版本错配和无生成配置均能准确区分；缺生图服务不阻止已具备其他依赖的图片构包。预检无生成、无秘密正文、无依赖安装；分发试验单独记录，不能伪装成预检。完成后立即推进 B，不能将预检当作项目终点。（切片 A 范围内已按上述实现与测试覆盖；“干净发行环境”整体复验归 E。）

### B. Skill 资源与脚本执行（M1）

2026-11-02 第一阶段已实现 `skill_run` 执行链（快照 + 受管 Node + 监管）；受管 Python 交付与完整验收矩阵见摘要“剩余”。2026-11-02（续）：内置制作 Skill 的应用适配已按 B/D 现状更新——`tools-app.md` 不再教“不要发明 `suite_package_status`”，改为 pending 后用 `suite_package_status(operationId)` 查终态（有界查询、重启后仍可查、不重复提交）；新增就绪检查 `authoring_check`、附件交接 `authoring_attach_image`、受管脚本 `skill_run`（含 `inputs` 只接受 `authoring/inputs/`）的适配说明，并如实标注 v2 构包/导出仍无入口。Skill 版本升 `x-zpet-production-version: 2`，`skills:sync`/`skills:check` 通过（core+app 两侧已同步）。

- [x] 支持按已注册 skillId、revision 和相对路径读取/准备必要资源，包含 scripts、references、JSON、模板与 assets；文本有分页/大小预算，图片经 D 的有界查看入口。
- [x] 由 native 准备保持相对目录结构的资源快照，copy 导入使用导入副本，link/global 源固定本次版本；输出进入当前桌宠作者 workspace，不覆盖 registry 来源。
- [x] entrypoint + argv + cwd + runtime 形成语言无关的显式调用（工具名 `skill_run`，A 已定稿）。native 选择校验过的受管 Python 或已有 Node（Python 待受管交付，当前返回 `managed-python-missing`）；不依赖裸命令名/PATH，不继承 Pi worker 的凭据环境。各 runtime 共用授权、取消与进程监管。
- [x] 复用任务范围 execute 授权、拒绝、动态降权、超时、输出上限、取消与平台进程监管；读取资源不自动授权执行（每次执行均经确认卡），full 也不解除现有私有目录边界，read-only 任务直接拒绝。
- [x] 版本包含实际脚本及资源 hash；执行前复核身份，处理源文件变化、移除、路径逃逸、内部链接、Windows reparse point 和超大目录。合法顶层 link import 的语义保留（canonicalize 后的顶层目录身份）。
- [ ] 明确可编辑工作副本与批准版本的关系，不宣称同用户 chmod 是隔离。支持运行时/脚本兼容诊断、有限审计、版本变化后不混用旧批准。（快照隔离与审计已实现；跨执行批准复用未做。）
- [ ] 扩展同源同步与检查以支持官方选定脚本/资产，不复制私人适配或凭据；未知同名文件冲突仍拒绝静默接管。（2026-11-02：同步器已支持内置 Skill 的 `scripts/`（仅 .mjs/.js/.py，私有路径与大小校验、链接拒绝、drift 与未管理冲突沿用既有规则，core/app/personal 三目标同步）；资产目录与官方脚本内容本体待 C（构包器）交付后填充。）

**验收**：受管 Python 执行合成作者 Skill，读取邻接 JSON/图片并生成实际产物；已有 JS 适配做同合同回归。copy 后移走原目录仍成功；builtin/import/global 与另一只桌宠都验证；取消、拒绝、资源变化、缺依赖和中文/空格路径覆盖。Windows 仍如实说明现有命令权限，不声称增加了 OS 文件沙箱。（2026-11-02：Windows x64 真实实测已完成——QZQ-BRO 上 `cargo test --lib skill_run` 8/8 通过，含中文/空格路径、超时/取消、inputs 与 attach 端到端；证据见 [报告](../../material/reports/skill-run-windows-verification-2026-11-02.md)。受管 Python 执行仍待发行决策。）

### C. 可分发作者组件（复用 0152）

- [ ] A 定稿后与 B 并行，由 0152 实现已有透明图 → 当前 v2 包的公开装配入口，支持受当前 schema 允许的动作集合、routes、persona/lore 和明确 metadata.version，不强制旧 18 槽。
- [ ] 输入为作者配置与文件，输出为候选/最终包、机器可读报告和产物身份；检查引用、图片字节、路径、动作与版本，采用原子输出，不覆盖既有版本。
- [ ] 校验必须复用 canonical parser，并做与应用导入器的 parity；诊断函数或 ZIP 创建不能作为合法判定。提取窄 authoring 入口，不把 offline importer 的私有状态写入 API 带进组件。
- [ ] 作者侧优先复用 Python 工具并提供固定依赖的可分发组件；单独在构建期打包 canonical TS parser 的窄 Node 校验适配，通过有界文件/结构化结果交接。不要求用户在运行时准备 checkout、esbuild、Vite、npm install 或 pip 安装。现有 ops/load-zpet-import-api.mjs 是开发入口，不能直接冒充发行组件。
- [ ] 定义组件/包契约/宿主版本兼容与错误；由主仓库接入分发，工具仓库如需消费则引用固定产物或同源生成结果，不另维护相异 schema。

**验收**：仅用应用托管的解释器/作者组件即可构建并解析 v2，无系统 Python/Node 或源码依赖；好包及悬空 route、错误素材、缺版本/版本冲突等 fixture 与应用行为一致。M2 先保留已合格透明图，缺 rembg 不影响安装基础依赖、模块加载与构包。

### D. 图片与安装交接（M2 的必需前置）

2026-11-02：安装状态查询薄入口 `suite_package_status` 已实现（第 21 个应用工具，只读本地执行）；图片消息与工具共存、附件进入作者工程等图片侧仍未开始。

2026-11-02（图片侧第一阶段已实施）：门控放行落地——`pi_transport.rs::supports_request` 从"`!tools && 无图`"改为按 `supports_image_route` 的路由能力判断（签名加 provider/format，`streaming/mod.rs` 传入归一化路由），图片轮次现在直接创建 assistant 任务并保留应用工具，不再回落普通聊天路由。投影侧复用既有 v6 图片投影（附件元数据校验、data URL 解码、parts 顺序、512 KiB 文本帧 + 图片字节独立预算）与 worker 诊断 elide；取消经任务注册表贯穿；detailed 诊断捕获有 capture-limit 上限不会全量落盘 base64；纯图轮次的任务标题为空串（`begin_task` 接受）。Rust 549 全过（含更新后的门控断言）。`image-input` readiness 已升 v2 合同（`authoring-readiness.v2.json`，三层 fixture 同步切换，v1 保留为历史）：状态跟随 Pi transport 开关（ready/unsupported），`runtime-managed-python` 仍保持 v1 语义。尚未做：真实 provider 下图片 + 应用工具同轮的端到端实测（E 验收）、附件进入作者工程（bullet 2）、vision+tool 组合能力的路线核对（bullet 3）。

- [x] 与 B/C 并行支持图片消息与助理工具共存；既有图片 parts、附件身份、预算、诊断脱敏和取消贯穿 Pi assistant 投影，不能只删除 supports_request 的门控。（证据：门控按路由能力放行；投影复用 v6 图片路径的附件元数据校验/解码/预算，worker 诊断 elide，取消经任务注册表贯穿，detailed 捕获有上限。真实同轮实测归 E。）
- [x] 支持经授权的附件进入作者工程、已生成/已有图片供模型有界查看，返回图片及可核对的 artifact 身份；不能把 base64 图片当文本塞进模型或打开任意私有资产路径。（实现：第 22 个应用工具 `authoring_attach_image`——storageRef 必须锚定 attachmentId 与白名单图片扩展名，读源 ≤8 MiB，原子写 `<workspace>/authoring/inputs/<id>.<ext>`，返回 artifactPath/sha256/bytes/mediaType 身份，同 hash 幂等、不同内容 `artifact-conflict` 不覆盖；不回 base64、只回 workspace 相对路径。只读任务经 semantic side effect 规则拒绝。"有界查看"沿用 bullet 3 的视觉路线能力；`skill_run` 的工作区 inputs 交接仍待补。）
- [x] 对实际支持 vision + tool 的路线开启组合能力；不支持的路线明确提示/返回可继续的结果，不静默换模型或丢参考图。区分聊天模型视觉能力与生图模型能力。（证据：native 侧 v6 投影对全部 wire format 接受有界图片 parts 且 `supports_request` 已按路由放行（2026-11-02 门控改动）；renderer `ai-gateway.ts` 的 gateway-preflight 以 `route.vision` 与独立 `model.supportsVision` 两套事实前置判定，图片轮次在无 vision 路线明确以 `route-vision-disabled` 失败并返回可继续结果，不静默换模型或丢图；生图能力仍由 `image-provider` 阶段单独报告，二者未混用。真实 provider 下的组合实测归 E。）
- [x] 新增安装状态查询薄入口（`suite_package_status`），读取既有 app-owned job，并绑定当前实例与已授权 operation 身份；只回必要阶段、结果、错误与 suiteId，不泄露其他宠的私有数据（不含 payload 路径、origin、instance 等路由证据；与外部 CLI 读同一 install-jobs 事实源）。
- [x] 安装 pending 保留同一 operationId，轮询有界（共享每任务 16 次应用工具调用预算，工具描述要求克制轮询）；聊天结束/重启后允许授权用户查原任务结果（job 持久化于 install-jobs，重启后可查终态），不盲重投（缺 job 返回 `install-job-not-found`）。提交成功不表示切宠或视觉效果已经验收。

2026-11-02（附件交接设计定稿，供下一轮实施）：已有基础——聊天附件经 `chat_write_image_attachment_file` 落盘于 AppLocalData/chat/attachments/<session>/<attachmentId>.<ext>，读取侧 `resolve_chat_attachment_read_path` 已有 storageRef 前缀/逃逸校验；`LocalContext.preferences_root` = AppLocalData 根可直接组合该根。定稿：新增第 22 个应用工具 `authoring_attach_image`（native 本地执行，写作者 workspace，无确认卡——与 file tools 同级）——参数 `attachmentId` + `storageRef`（必须以 `chat/attachments/` 开头且文件名 `<attachmentId>.<ext>` 匹配，扩展名限 png/jpeg/webp）；读源 ≤8 MiB，算 SHA-256，原子写 `<workspace>/authoring/inputs/<attachmentId>.<ext>`（已存在同 hash 幂等复用，不同则 `artifact-conflict` 不覆盖）；返回 `{ok,code,attachmentId,artifactPath,sha256,bytes,mediaType}` 作为可核对 artifact 身份，不回 base64、不回绝对路径之外的私有资产。配套：`skill_run` 增加 `inputs`（workspace 相对路径列表，快照时校验在 workspace 内并拷入 run 目录），完成"附件 → 工程 → 脚本消费"的交接；worker 合同、审计 summary（target=attachmentId）、Rust 负例（逃逸/非白名单/超限/冲突）同批交付。"有界查看"限于模型已有视觉路线（bullet 3 证据）与后续轮次把工程图片作为附件注入，本轮不引入工具结果内嵌图片。

2026-11-02（`skill_run` 工作区 inputs 已实施，D 最后一块完成）：`SkillRunRequest.inputs` 仅接受 `authoring/inputs/<文件名>`（≤16 项、≤512 字节、无子路径/逃逸），快照阶段 canonicalize 后必须仍在 pet workspace 内，缺失报 `input-not-found`、越界 `input-out-of-scope`，预算并入既有 512 文件/128 MiB，产物落到 `<runDir>/inputs/` 并进 run-manifest；`HostRequest.skillInputs` 透传（确认卡仍 confirm，命令参数不变），worker 合同同规则校验并新增逃逸/外来路径负例。Rust 552、worker 152 通过。D 节全部 bullet 完成；剩余为 E 的真实 provider 同轮实测与 B 的受管 Python 交付。

**验收**：真实图片 + 至少一次工具调用同轮成功；超大/不支持图片与 tool capability 缺失如实失败；包安装 committed/failed/pending/失联均能区别，状态查询无重复安装。外部 CLI 与内置工具读取同一安装事实。

### E. M2 集成与干净发行验收

- [ ] 将内置制作 Skill 的应用适配接到 B/C/D，只在 A 的阶段就绪时使用对应能力；创建符合工程规范的当前成品、历史素材与 exports，记录实际输入/输出及版本。
- [ ] 用已授权透明图和合成角色资料运行完整路径：看图/设定 → 工程 → 动作与 persona/lore → v2 包 → parser → 安装 → committed。分别从图片附件和授权外部文件开始。
- [ ] 使用独立的预期断言检查图片对应、行为路由、persona/lore 清洗后字段和版本，再通过用户已请求的激活验证可见表现；不只依赖模型口头“成功”。（2026-11-02：验收工具 `ops/check-zpet-package.mjs` 已就绪——用 canonical parser 解析真实 `.zpet` 并对照显式期望文件做严格子集断言（身份/版本/素材数/appearanceRef/动作组/路由/gallery/persona/knowledge 存在性与字节数），失败给可读路径；真实包冒烟通过。激活后的可见表现验证仍需实机。）
- [ ] 默认宠与新建宠分别验证，并证明安装新宠不会中断原创作者；重开聊天能够定位工程和既有安装结果。
- [ ] macOS Apple Silicon 与 Windows x64 的发行形态验收：无 checkout、系统 Node/Python 或私人服务；无相关依赖的隔离环境不能用已配置开发机 PATH 冒充。

**交付**：用户拿到应用及自己的聊天模型连接，用已有图就能制作并安装新宠。此时可以独立发布该阶段，但总任务仍保留 F，不能宣称已完成联网生图路线。

### F. 图像生成与局部续作（M3）

- [ ] 首先选定一条普通用户能配置、支持目标画风输入的真实图像服务路线，固定 endpoint/auth/model 能力及依赖；不默认使用开发者 localhost 服务，不以聊天连接能用推导图片生成可用。provider 选择在实现前核对实际合同，当前不预定品牌或费用。
- [ ] 定义版本化生成计划：完整 prompt、模型、按顺序及角色区分的参考图、选定动作/输出、预算与重试范围；正文由 Skill 编排，宿主验证后交给执行器。禁止只传槽位标题或 style 字符串即宣告母版生效。
- [ ] 复用可恢复的 app-owned job/status/cancel；生成输出通过受支持 artifact 交接进入工程。适配已有 Hatch 生命周期时明确旧/新计划版本，旧 run 不静默改写。
- [ ] 提供候选图审阅、选图和按目标图修复；图片处理依所选路线交付受支持组件，透明图片不重复抠图。只补单图、重做处理或重构包不触发整套重生。
- [ ] 凭据留在 native 受控边界；确认/费用沿既有用户授权范围，能力增加或扩大重试范围不得借历史记录自动授权。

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
