# Skill 脚本执行与桌宠自助创作闭环调查

> 日期：2026-10-31
> 性质：当前源码调查与候选方案；未成为产品承诺，未修改执行权限或发行设置。
> 范围：默认桌宠利用制作 Skill 创建、续作并安装新桌宠。
> 后续：用户要求的开发计划已记录为 [ZP-2026-0158](../tasks/verifying/ZP-2026-0158-skill-execution-and-pet-authoring.md)，包含交付依赖、第一 PR 和分阶段验收；本稿保留当时调查依据；当前实现与验收以任务及长期架构为准。
> 2026-11-01 补充：运行环境建议改为语言无关的执行接口、优先复用 Python 作者脚本，保留 Node/Pi 与 canonical parser；最初 JS-first 是分发成本建议，不是制作生态约束。具体托管 Python 方案仍待双平台验证。

## 结论

桌宠已经有通用终端能力，不能概括为“不能执行脚本”。准确的问题是：**Skill 的发现、正文读取、资源定位、运行环境和产品交付没有连成稳定链路**。全局 Skill 在外部路径、解释器及依赖已就绪且获得任务授权时，可以通过现有 bash 执行；复制导入的脚本却保存在受保护的应用目录，缺少受支持的执行桥接。

默认宠与用户新建宠没有不同的脚本权限；能力属于宿主。制作方法已由 ZP-2026-0156 同源治理，但普通发行环境没有同时得到完整作者工具链。只增加脚本入口仍不能满足“安装应用后让桌宠制作新宠”。

建议保留统一制作 Skill，补两项基础：**注册 Skill 的受控资源/执行入口，以及可分发、可诊断的作者工具组件**。以“已有图片 → 作者工程 → 带 persona/lore 的 v2 包 → 校验 → 在线安装终态”为第一条验收链，再接完整生成与局部续作。

## 调查依据

本仓库核对基线为 `e91406f563055c42ea6b9ab7d38cd66b19d00c6f` 及本次工作区。并行存在的人格编辑/UI 变更不属于本调查。独立 `QZQ/z-pet-tool` 本机 checkout 基线为 `75f7c7fdd8eb78b09f1be56ca8de5ea44941b153`；仅只读核对相关源码，不代表发行包或用户安装环境的实机结果。

### 终端已有，Skill 资源桥接缺失

| 环节 | 当前实现与证据 | 实际影响 |
| --- | --- | --- |
| 通用执行 | [file-tools.mjs](../../ops/pi/file-tools.mjs) 的 bash 覆盖脚本与 CLI；[shell.rs](../../src-tauri/src/commands/assistant/shell.rs) 管理执行、超时、取消和输出 | 可复用现有进程管理，不必另造 Agent 执行循环 |
| Skill 正文 | [skills.rs](../../src-tauri/src/commands/skills.rs) 的 project_skill_load 不返回所选 Skill 的 directoryPath | 相对脚本路径没有稳定、与所选版本绑定的根目录契约 |
| Reference reader | 同文件 reference_path 仅接受 references/ 下 md/markdown/txt | scripts、JSON、模板和图片不能通过此接口取得 |
| 来源路径 | project_skill_list 透传 sources；global/import 可含路径，import 的是 origin_path，builtin 来源路径为空 | 不是完全没有路径，但 copy 模式按原路径执行会绕过已导入快照 |
| 复制导入 | [import.rs](../../src-tauri/src/commands/skills/import.rs) 保留脚本；[state.rs](../../src-tauri/src/commands/skills/state.rs) 将 registry 放在 app data 的 skills 目录 | 保存成功和 hasScripts 不证明可执行 |
| 私有目录保护 | [assistant/mod.rs](../../src-tauri/src/commands/assistant/mod.rs) 与 shell.rs 拒绝当前 workspace 以外的 app data | macOS 下 copy 导入脚本无法直接从安装位置运行 |
| 系统差异 | macOS 用 sandbox-exec/Bash；Windows 用 PowerShell 5.1 与 Job Object | Windows 没有等价文件系统沙箱，不能称为跨平台 OS 隔离 |
| 运行环境 | 私有 Node 用于 Pi；shell 清空继承环境，macOS PATH 未加入私有 Node | 不能推导普通用户可执行 node、Python 或任意 CLI |

现有 [Skill 测试](../../src-tauri/src/commands/skills/tests.rs) 验证脚本保留、发现及 reference 限制；未验证“导入有相对脚本和资源的 Skill，删除原目录后继续执行”。依赖诊断只识别有限的绝对路径声明，不是解释器、模块、CLI 版本或 provider 就绪检查。

### 制作发行链不完整

- [tauri.conf.json](../../src-tauri/tauri.conf.json) 随包资源为 Pi、Skill 和许可证，平台配置的外部二进制为私有 Node。[Hatch executor](../../src-tauri/src/commands/hatch_tasks/executor.rs) 从 ZPET_HATCH_COMMAND 或 PATH 查找 zpet-hatch，没有交付其 Python、Pillow、rembg 等环境。
- [能力清单](../../src-tauri/src/commands/assistant/app_tools.rs) 的 capability_entry 将注册工具标为 available: true，未探测执行器/provider。[前端调用](../../src/assistant/assistant-app-tools.ts) 可先返回任务已启动，后台才发现 CLI 缺失。
- [reference.rs](../../src-tauri/src/commands/hatch_tasks/reference.rs) 创建 provider 时只写 id: app-native-cli，每份 prompt 只写槽位标题。独立工具 bgremove/hatch.py 的 generate_run 原样读取该文件交给 provider，未再拼接母版。App 路径绕过了独立 CLI prepare_run 的母版解析。
- 独立工具 bgremove/generate.py 默认 endpoint 是 http://localhost:8000，模型 banana pro；生成使用专用 email/password 登录协议，HTTP 还要求显式放行。普通聊天连接摘要不能证明这个生成通道就绪，应用没有将当前制作路线的模型/母版配置接入该路径。
- 因此用户自己装好 CLI 仍不足：prompt、provider、素材与包字段还需要接通。以上是跨仓源码链证据，未发起真实付费生成。

### 入口、交付和更新断点

- **参考图轮次没有助理工具。** [pi_transport.rs](../../src-tauri/src/commands/ai/pi_transport.rs) 的 supports_request 在消息列表存在 Image 时返回 false；[streaming/mod.rs](../../src-tauri/src/commands/ai/streaming/mod.rs) 因而不创建 assistant task。用户“发一张图并让桌宠制作”会命中门控。当前 Pi 已覆盖多种 wire format，不能归因于旧的单一 Chat Completions 支持范围。
- **Hatch 无法表达新版制作方法。** [应用适配](../../.agents/skills/zpet-character-production/references/tools-app.md) 已明确：单参考、固定 18 槽、无完整 prompt/模型选择，无通用已有图加工入口，不收 persona/lore，也无作者工程创建/接手/导出专用接口。
- **构包器仍需收敛。** [ZP-2026-0152](../tasks/done/ZP-2026-0152-zpet-v2-package-assembly-convergence.md) 已记录通用 CLI v1、Hatch v2、自由素材组装、包内版本和真实 parser 校验缺口；本次不另起重复构包器。
- **模型缺安装终态查询。** 在线安装已有 app-owned job，但 typed tools 未公开按 operationId 查状态；返回 pending 后不能可靠宣告 committed。
- **更新仍依赖宿主。** [同步器](../../ops/sync-pet-production-skill.mjs) 管理入口和 references，不是通用 scripts 分发器；bundled 内容跟随应用构建。registry 对同名来源采用 builtin 优先，更新个人同名 Skill 不会覆盖应用旧副本。治理记录明确未更新用户日常安装版。

## 推荐方案

### 通用 Skill：资源准备与轻量执行

为已注册 Skill 提供按 skillId + 相对路径的资源读取/准备，必要脚本、模板与资产形成保持相对目录的有界快照。copy import 使用导入副本；link/global 源按本次实际版本准备。授权、停止与审计复用现有任务体系，输出进入当前作者 workspace。

执行时显式传 entrypoint、argv、cwd、runtime，native 选择已校验解释器。2026-11-01 修订建议：优先复用 Python 作者脚本并交付受管环境，已有 Node 适配继续复用；不要求作者全部改写 JS。缺解释器/模块/CLI 时返回明确原因。普通 Skill 不强制新增专有 manifest；可选依赖声明用于预检，声明本身不证明执行成功。

资源内容纳入版本/hash，不只检查 SKILL.md。准备和执行之间重新检查对象，处理路径逃逸、资源替换、内部 symlink/hardlink 和大小预算；合法 link import 的顶层身份按已有模式解析，不能一概拒绝。明确工作副本与来源版本的区别，不声称同一 OS 用户下 chmod 就构成隔离。

不放行整个 app data，不授予 .zpet 执行权，不继承 Pi 的模型凭据环境。Windows 继续如实说明现有授权模型，额外 OS 沙箱属于独立决定。

### 作者工具：分发可用能力，方法留在 Skill

用公共、版本化 CLI/库承载工程装配、图片处理、包构建和校验；共用 canonical parser，不给每份 Skill 复制 schema。作者侧优先复用 Python，canonical TS parser 经打包 Node 适配执行。Python 解释器/基础库与 rembg/模型分开管理；已有透明图构包不应安装或加载整套抠图库。具体组件分发方式先验证，不假定系统 PATH 已有全部依赖。

宿主继续拥有凭据、计费生成、长任务和在线安装。模型可用脚本准备完整 prompt、模型、有序参考和选定动作计划，再交给宿主工具。结果必须有受支持的 artifact 交接与图片查看能力，才能进入作者工程、视觉审阅和局部续作；脚本不能自行读取私有 Hatch 目录或凭据库。

短命令沿现有超时/取消生命周期，长生成复用 app-owned job，不用脱离进程或守护脚本绕过管理。无需先建设插件市场、MCP 平台或长驻通用服务。

### 更新：稳定接口与兼容版本

第一版可随应用分发作者组件，先证明闭环；同时为 Skill、组件和宿主能力建立版本要求。新画风、prompt 编排和局部制作脚本在已有 API 内演进，避免每次都增加 Rust tool schema。

若要独立于应用发版更新官方制作能力，后续提供明确来源、版本校验、兼容检查、回滚与用户可见记录的组件更新路径，复用同一 Skill 身份，不能依赖同名外部副本覆盖 builtin。production-sync.json 是同源回执，hash 不是发布者真实性证明。执行组件独立更新涉及正式分发与信任边界，应单独作产品/发行决定，本次没有启用远程代码更新。

| 候选 | 判断 |
| --- | --- |
| 只把 Skill 目录交给 shell | 不解决导入快照、私有目录、解释器或制作依赖，不作为主方案 |
| 受控资源快照与现有执行管理 | 推荐通用基础，保持标准目录，无需所有 Skill 重写 |
| 所有步骤都新增 typed tool | 仅用于必要宿主边界；图片加工与编排过度固化仍会拖慢更新 |
| 版本化作者组件与少量宿主工具 | 推荐制作路径；renderer/runtime 仍只消费包和受支持结果 |
| 恢复整套 Lab 页面 | 当前无需，问题是聊天制作闭环，旧 Lab roadmap 保持 deferred |

## 分期与验收

1. **就绪状态与资源执行。** 分开表示已发现、可读取、可执行、缺依赖和版本不兼容。无付费 preflight，不用真实生图探测。验证带相对脚本、JSON 和 assets 的 Skill；copy 后移走原目录仍能执行。
2. **已有图片的完整制作。** 干净安装环境的默认宠读取授权透明图片、保存作者工程，创建包含现有字段 persona/lore、正确动作/路由和版本的 v2 包，经真实 parser 后在线安装，查到 committed。复用 ZP-2026-0152 的组装工作，补安装状态入口，不重造安装服务。
3. **生成与续作。** 参考图轮次具备工具；接通真实图像连接；完整母版、有序多参考、模型和所选动作实际传入。可以查看候选图、只补单张或重做处理，不强制整套 18 图。研究 sidecar 仍不作为运行时机器输入。
4. **按兼容版本独立更新。** 首个发行闭环完成后，验证新版方法/脚本与旧宿主的兼容；更多语言和大依赖后续扩展。

在 macOS Apple Silicon 和 Windows x64 的 WebView 模式验收；无开发仓库、系统 Node/Python或私人生成服务。先用已有素材消除生成费用变量，再用已配置连接测生成。覆盖中文/空格路径、资源变化、缺依赖、取消、重启续作和安装 pending/failed/committed。默认宠及另一只新建宠各跑一次，避免创作能力硬绑到小 Z。

Skill ready、echo 成功、生成已接受、ZIP 写出或安装 pending 都不足以验收；必须核对图片、行为、persona/lore 与安装终态。

## 本次验证与边界

- `npx vitest run ops/pi/file-tools.test.mjs ops/pi/app-tools.test.mjs src/skills/pet-skill-contract.test.ts src/hatch/hatch-tauri-task-runner.test.ts`：4 文件、184 项通过。最初误用 node --test 触发 Vitest runner 错误，改用项目命令后通过，不计作产品失败。
- `cargo test --lib commands::skills::tests`：47 项通过、1 项需要个人目录的既有测试 ignored。
- `cargo test --lib commands::assistant::tests::shell_`：6 项通过，覆盖真实文件操作、任务授权复用、私有目录保护、只读限制、取消与超时。
- `npm run docs:check` 与 `git diff --check`：通过；草案不在 docs:check 的正文扫描范围，另行检查本稿相对链接和文本格式。
- 本次未对日常安装版进行端到端测试，未付费生成、安装新宠或读取凭据；未修改运行时代码、权限、发行配置及已有任务状态。
- 关联：[制作 Skill 治理](../tasks/done/ZP-2026-0156-pet-production-skill-convergence.md)、[构包收敛](../tasks/done/ZP-2026-0152-zpet-v2-package-assembly-convergence.md)、[在线安装服务](../tasks/done/ZP-2026-0153-live-zpet-install-service.md)。后续实施需独立验收任务，本稿只提供范围与依据。
