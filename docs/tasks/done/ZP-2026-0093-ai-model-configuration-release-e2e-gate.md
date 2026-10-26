ID: ZP-2026-0093
Kind: ops
Priority: P0
Title: AI 模型配置开源发行 E2E 门禁
Owner: qzq
Created: 2026-09-27
Updated: 2026-10-26
Scope: ai, tauri, e2e, release
Source: 2026-09-27 AI 模型配置开源发行审计
Depends-On: ZP-2026-0084, ZP-2026-0085, ZP-2026-0086, ZP-2026-0087, ZP-2026-0088, ZP-2026-0089, ZP-2026-0090, ZP-2026-0091, ZP-2026-0092
Related: ZP-2026-0023, ZP-2026-0069, ZP-2026-0113

# AI 模型配置开源发行 E2E 门禁

## 当前交接摘要（2026-10-26）

- 当前 Pi 路线已完成门禁返工：随包 Node / manifest / 哈希及真实 ready 预检、流式 fixture、完整观察与 secret 扫描、11 动作回执均接入；保留原负例、16-token 预算与凭据边界。
- 实机捕获并修复 store.reload 权限缺口、首次缺文件保存失败、同窗口写队列旧结果覆盖新删除，以及验收临时路径 / Windows profile / 聊天会话就绪竞态。生产 Pi 路径安全检查未放宽。
- 故障注入已落地（ZP-2026-0084 最后一项）：门禁新增 5 个动作 `fault-seed` / `fault-load-timeout` / `fault-settings-read-denied` / `fault-settings-write-denied` / `fault-restart-consistent`。读 / 写失败是隔离 profile 上的真实文件权限故障（自检"同一用户已被拒绝"，无效注入判失败）；加载超时走 canonical store seam。
- **双平台门禁已闭环**：macOS arm64 与 Windows x64 各跑一次完整 16 动作，均为 439 项 renderer / native 检查 + 107 项编排检查全通过、secret 扫描 0 泄漏。Windows 回执是干净提交 `fa7adfab` 构建（`workingTreeDirty=false`），包括真实 `icacls` / `attrib` 读 / 写权限注入与原生 `os error 5` 写失败。证据见[故障注入验收报告](../../material/reports/ai-persistence-fault-injection-2026-10-26.md)。
- macOS / Windows 历史 11 动作全量通过（修复轮）的版本、检查数、证据哈希和限制见[持久报告](../../material/reports/pi-ai-release-gate-repair-2026-10-26.md)。该轮基线为文档治理提交加工作区修复，不冒充干净提交构建；故障注入轮的 Windows 回执补上了干净提交构建这一项。
- 任务已验收（2026-10-26 维护者接受）：门禁自身的实现与双平台证据已齐；配套的 [ZP-2026-0085](../done/ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md) 安全边界三项全部签收，Linux 由维护者认定为不支持平台、不设权限门禁。本轮不发布正式 Release，DComp 不在默认门禁。

## 当前返工与验收清单

- [x] 去除失效后端选择与 native/genai 固定路线假设，更新脚本、相关契约测试和报告元数据，使实际执行层 / worker 版本可核对。
- [x] 对当前 Pi 路线复核 noauth、Key 轮换、模型发现、错误分类、请求预算、终态、跨窗口与备份断言，沿用既有隔离 profile / HOME / 合成 token 边界。
- [x] macOS / Windows 分别完成当前 11 动作全量重跑和编排检查，报告 commit、平台、执行层、覆盖 / 未覆盖及 secret 扫描范围；0129 的局部报告只按匹配断言引用。
- [x] 完成加载超时、凭据权限与磁盘写入失败的实机注入，证据与 ZP-2026-0084 共享；ZP-2026-0085 的安全确认和平台权限缺口独立保留。（macOS：真实 chmod 读 / 写故障 + canonical seam 加载超时；Windows：真实 `icacls /deny` 读故障 + `attrib +R` 写故障 + 同一 seam 加载超时。两个平台各 5 动作 76 项 + 9 项跨动作断言全通过。凭据文件权限不注入，原因与边界见报告：Rust 层读写前重设 0700 / 0600，注入会被应用自愈。Windows 宿主机补跑已于 2026-10-26 完成）
- [x] 根据当前支持平台与实际覆盖同步发行 checklist / 长期架构；维护者安全审核仍独立保留。

## 历史实施与验收（2026-09-28 至 2026-10-10）

实现完成并在 macOS 本机全量通过（`ALL CHECKS PASSED`），等待维护者验收。核心交付：

- **Loopback provider fixture**（`ops/ai-loopback-provider-fixture.mjs`，仅 127.0.0.1、动态端口、scenario 随 URL 首段切换）：最小 / 流式（SSE）响应、流式首块后中断、HTTP 401/402/403/429/5xx、`/models` 变化 / 空列表 / 额外模型 / 404、模型不存在、智谱套餐外模型与 1113 余额、挂起（超时）、坏 JSON；`guarded` 只接受固定合成 token（验证 Key 轮换），`noauth` 拒绝任何 Authorization（验证无 Key 本地服务不发空头）。观察日志只记录方法 / 路径 / 状态 / Authorization 存在性 / model id，绝不记录 secret 或聊天正文；契约由 `ops/ai-loopback-provider-fixture.test.mjs`（29 例）锁定。
- **桌面发行 E2E**（`ops/run-ai-release-e2e.mjs`，`npm run ops:ai-release-e2e`）：隔离 identifier（`com.qzq.zpet.e2e`）+ 隔离 HOME + `ZPET_AI_BACKEND=native`，六组动作 fresh → configure → restart → cross-window → backup → cleanup；固定 native / genai 路线保证确定性。e2e view（`src/bootstrap/e2e-ai-persistence-view.ts`）在保留 0084 save/read 语义上扩展发行动作；二级窗口用真实 `pet-chat` / `pet-console` 标签运行 observe 角色（定向事件回传，`e2e_report_result` 仅 main 窗口触发退出）。
- **发行硬门禁 + checklist**（`docs/ops/release-checklist.md`）：任何 P0 检查失败非零退出；脱敏报告写入 `local/e2e/ai-release-e2e/<ts>/report.{json,md}`（含平台 / commit / 命令 / 覆盖与未覆盖清单 / 已扫描 token id 清单），编排层额外断言 fixture 观察（Authorization 存在性、路径、旧 Key 被拒）与 secret 扫描——fixture 导出的全部合成 token（当前 Key 与轮换旧 Key）逐一扫描 app stdout、报告本身与 credentials.json 之外的隔离文件（阶段审查收口：单 token 扫描会让旧 Key 泄漏误放行）。
- **调试与实现边界**：`--action <a1,a2>` 子集仅用于调试复用（不重置隔离数据），完整门禁必须全量运行；DNS 失败场景使用 RFC 6761 保留的 `.invalid` TLD（保证永不解析）模拟。
- **门禁捕获并修复两个真实基线 bug**（见下节）。

剩余：无阻塞项。真实 Provider 显式补充验收（可选，不作唯一证据）与安装器级链路仍不覆盖，发行说明须声明；凭据安全边界的裁决已由 [ZP-2026-0085](../done/ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md) 于 2026-10-26 完成。

2026-10-10 [ZP-2026-0113](../done/ZP-2026-0113-native-responses-connection-probe-contract.md) 为本入口补齐原生 Responses 探测覆盖并全量复跑通过：六动作 283/283 检查（configure 238/238、restart 23/23）与编排 23/23。新覆盖包括请求预算、2xx 假成功、headers 后超时、编辑 / 删除后的旧结果拒绝、失败不禁用连接与冷启动 verified；fixture / 编排契约 67 例通过。持久脱敏证据见 [报告](../../material/reports/native-responses-probe-acceptance-2026-10-10.md)，本任务原有维护者验收与跨平台范围保持独立。

## 历史门禁捕获的基线 bug（2026-09-28 修复）

1. **`ai_discover_models` IPC wire tag 不匹配**：前端与持久化统一使用 `{type:"openai-models"}`，Rust `AiModelDiscoveryConfig` 的 kebab-case 推导 tag 是 `open-ai-models`，导致真实控制台的模型发现刷新全部被反序列化拒绝（表面为 `provider-unavailable`；Rust loopback 测试直接构造枚举、前端测试 mock runner，均未覆盖 wire 层）。修复：`src-tauri/src/commands/ai/types.rs` 显式 `rename = "openai-models"` + `alias = "open-ai-models"`，新增反序列化测试。
2. **非设置窗口的 AI 持久化 bootstrap 崩溃**：`createIntentAiCredentialStore` 构造时无条件 `await listRefs()`（`ai_list_local_credential_refs` 仅允许 pet-console / main / pet-lab），真实 `pet-chat` / `pet-quick-input` / `pet-story` 窗口会以 `load-failed` 降级、聊天被存储级错误阻断。修复：`src/ai/ai-credential-store.ts` 只吞窗口边界拒绝（`ai-credential-window-not-allowed`），其他失败仍抛出保持 0084 显性降级语义；这些窗口的凭据存在性本来就走原生 `ai_has_chat_credential` / `resolveCredential`，未扩大任何 credential IPC 权限。

## 目标

用真实安装 / 启动 / 重启 / 多窗口链路验证用户可以从零完成 AI 配置，并且所有失败都能恢复；把模型配置列为开源发行硬门禁。

## 验收矩阵 → 历史实现映射

以下勾选表示旧执行层已跑过的场景，供当前 Pi 重跑逐项对照；不表示 2026-10-25 已重新验收。

- [x] 全新安装、无配置、打开聊天和快捷输入。→ `fresh` 动作（bootstrap ready、零连接、零凭据 ref、首启向导 offer、聊天 readiness blocked、无启用模型即演示模式资格）。
- [x] API Key 推荐路径保存、重启、重新打开聊天并发送首条消息。→ `configure`（错 Key 401 → recent-failure + api-key 修复方向 → 轮换正确 Key → verified）+ `restart`（冷启动读回同一 configurationId / credentialRef / 模型，native 流式首条消息完成）。
- [x] 无 Key 的 Ollama / 自定义本地服务路径。→ `configure` 的 nokey 连接（authPolicy none）：保存、连接测试（credential_source not-required）、readiness ready、首条消息完成；fixture `noauth` 断言未收到 Authorization。
- [x] 智谱通用 API、Coding Plan endpoint 和模型发现路径。→ `configure`：四预设保存 + 路线 descriptor（region/mode）、Coding `/api/coding/paas/v4` `/models` 发现（套餐内 + 套餐外候选 + 目录版本记录）、Coding / 通用 endpoint 连接测试、官方 URL 端点错配检测与自定义地址不误报。
- [x] Key 缺失、无效、过期、无权限、限流、超时、DNS 和错误 endpoint。→ `configure` 失败矩阵（401/402/403/429/500/503、模型不存在、坏 JSON、挂起→request-timeout、127.0.0.1:9 连接拒绝、`.invalid` DNS），每条映射 `resolveAiConnectionFailureRecovery` 的主要修复方向。
- [x] 模型不存在、模型列表为空、远端返回额外模型和能力未知。→ 失败矩阵 model-not-found；发现场景空列表（可恢复）、额外模型（候选不自动启用由 0088 契约与单测锁定）、`/models` 401 / 404。
- [x] 持久化加载超时、凭据文件权限失败、磁盘写入失败、跨窗口设置刷新。→ 跨窗口刷新已覆盖（`cross-window`：pet-chat 标签第二窗口 refresh 读到主窗口的新选模 + 原生凭据存在 + 从该窗口连接测试）；加载超时 / 读权限失败 / 磁盘写入失败已由故障注入动作在 macOS 与 Windows 实机覆盖（`fault-*`，两平台 16 动作全通过），其中凭据文件权限故障按注入边界不纳入（应用自愈，见报告）。
- [x] 修改 Provider、endpoint、模型和 Key 后旧测试结果与旧凭据不会被误用。→ `configure`：重保存递增 testRevision 清除旧记录（unverified）、凭据轮换后旧 Key 被 fixture 拒绝（wrong-token 观察）、智谱套餐外模型不误用。
- [x] 删除连接、删除凭据、备份 / 恢复和 suite 导入不泄漏 secret。→ `cleanup`（连接 + 凭据删除、refs 清空、原生存在性 false）；`backup`（pet-console 标签真实密封 / 恢复 / 提交，信封不含明文、恢复 ref 在两窗口存在性确认）；suite 导出排除凭据由 0085 既有测试锁定；编排层 secret 扫描（stdout + 隔离 HOME 内除 credentials.json 外全部文件）。
- [x] IPC 不可读取完整凭据表；诊断和日志只含脱敏字段。→ `configure` IPC 探针（已移除批量命令不可调用、refs 列表无值、`backup_seal_credentials` 窗口边界拒绝）；静态边界测试（`ai-provider-runtime-boundary.test.ts`）继续守护命令面。

## 历史实现交付（2026-09-28）

1. [x] 建立 loopback provider fixture，覆盖最小响应、流式首块后失败、HTTP 状态和 `/models` 变化。
2. [x] 建立 Tauri 临时 profile，模拟冷启动、重启、权限、跨 WebView 和文件迁移。（冷启动 / 重启 / 跨 WebView 已实现；权限失败与文件迁移注入未实机覆盖）
3. [x] 将关键路径接入 WebView E2E；DComp 按仓库约定不作为默认门禁。
4. [x] 输出脱敏验收报告，记录平台、版本、入口、配置状态、失败恢复和测试命令。
5. [x] 将 E2E 纳入发布 checklist；任何 P0 场景失败都不能进入公开发行。

## 历史验收标准与结果（2026-09-28）

- [x] 以上矩阵在支持的平台上有可重放结果，真实 Provider 只作为补充，不作为唯一证据。（macOS 全量通过；真实 Provider 留给维护者显式补充）
- [x] 每个失败场景都有用户可见的错误类别和修复动作。（视图层逐条断言 `resolveAiConnectionFailureRecovery` / 智谱修复建议）
- [x] 重启后状态与发送请求使用同一连接、模型和 credential ref。（`restart` 的 same-connection / same-model / same-credential-ref 断言 + fixture 首条消息观察）
- [x] 运行 `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules`，并保留 E2E 脱敏报告。（见证据与回执）

## 非目标、风险与回滚

- 默认不在测试中使用真实 API Key、真实账单或真实用户数据。
- 真实 Provider 验收若因限流不可用，必须记录为未验证，不能用 mock 结果冒充通过。
- 若某平台无法提供完整桌面 E2E，发布说明中必须明确未覆盖平台和剩余风险（本门禁当前缺口：GUI 键盘自动化；安装器级安装 → 卸载 → 重装链路；0129 已有双平台安装 / WebView 证据需按断言复用。官方发行支持范围按 ZP-2026-0112，不把 Linux 改列为官方安装包门禁）。
- 本轮还包含严格 store 初读、首次写入 / AppData 初始化与同窗口写队列修复；如需回滚，按这些独立变更点及回归测试评估，不把缺失 reload 权限恢复为可发行状态。保留既有凭据安全修复和已退役的执行层边界，不得为重现历史回执恢复 native/genai 或放宽 secret 扫描。

## 证据与回执（2026-10-26 故障注入轮）

- macOS arm64 完整门禁 `npm run ops:ai-release-e2e` → `ALL CHECKS PASSED`：16 动作 439 项 renderer / native 检查（`configure` 238、`connection-entry` 44、`fault-load-timeout` 26、`restart` 22、`fault-settings-read-denied` 16、`model-pool-verify-chat` 15、`fault-settings-write-denied` 13、`fault-restart-consistent` 12、其余 6–9 项），107 项编排检查零失败，secret 扫描 22 文件 / 655,422 字节 / 0 泄漏 0 错误。回执 SHA-256 `cdf538ccc9c56249eb29b86ab230c36defe46a439cc2766745f5a373950e3d23`（基线提交 `65b5615`，workspace dirty）。持久脱敏摘要见[故障注入验收报告](../../material/reports/ai-persistence-fault-injection-2026-10-26.md)。
- Windows x64 完整门禁 `npm run ops:ai-release-e2e` → `ALL CHECKS PASSED`：同 16 动作、同 439 项检查逐项一致，107 项编排检查零失败，secret 扫描 292 文件 / 17,049,624 字节 / 0 泄漏 0 错误。回执 SHA-256 `4f3928aabef6a72296bd7c73b56fde4d0114d616da1f55158d1540c442a2c287`，基线提交 `fa7adfab`（`workingTreeDirty=false`，干净提交构建），随包 Node 24.21.0 win-x64 + Pi SDK 1.3.0 + 协议 6/7/7 自检通过，宿主系统 `10.0.26300`。故障事实：读 / 写注入自检均为 `EPERM` 且恢复后写入恢复；`load-timeout` 为 `degraded:timeout,ready`、`attempts=2`、`lateRecoveryMs=2515`；`read-denied` 为 `degraded:load-failed`、`attempts=2`；`write-denied` 为原生 `拒绝访问。 (os error 5)` 且 canonical 记录数在全部故障动作前后保持 13。
- 新注入手段：`ops/e2e-ai-fault-injection.mjs`（隔离 profile 真实权限故障 + 注入自检 + 恢复自检）、`src/bootstrap/e2e-ai-persistence-fault.ts`（canonical store seam 的延迟 / 挂起，仅验收视图导入）。契约测试：`ops/e2e-ai-fault-injection.test.mjs` 6 例、`src/bootstrap/e2e-ai-persistence-fault.test.ts` 7 例，编排脚本契约新增故障动作顺序 / 手段映射 / release 门禁 / 跨动作断言与 fault env 透传用例。
- 编排脚本新增能力：`--action` 子集可只跑故障组；注入后若自检未生效（如 root 运行）直接判失败而不放行；每个注入动作结束后恢复并再次自检，`meta.faultInjection` 记录 seam / file 两组注入的事实（不含路径以外的敏感信息）。
- 失败回执也包含进程 stdout 尾部（脱敏），便于区分"结果帧未生成"与"动作内断言失败"。

## 维护者验收（2026-10-26）

维护者 qzq 接受本任务交付，验收口径：

- **门禁证据**：认可 macOS arm64 与 Windows x64 两份完整回执（各 16 动作 439 项 + 107 项编排检查，secret 扫描 0 泄漏），其中 Windows 为干净提交 `fa7adfab` 构建。
- **覆盖声明**：安装器级安装 → 卸载 → 重装、GUI 键盘自动化、真实 Provider 三项不计入本门禁；真实 Provider 只作可选补充证据，前三项按"发布说明须声明"处理。
- **配套安全裁决**：[ZP-2026-0085](../done/ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md) 三项边界（无 keyring 的明文凭据、Windows ACL 风险文案、`pet-lab` 只写不读白名单）全部接受，Linux 认定为不支持平台、不设权限门禁。
- **本轮权限扩张**：接受 `store:allow-reload` 加入 pet-chat / pet-console / pet-quick-input / pet-story 四个 capability。这四个窗口原本已持有 `store` 的 load / get / set / save，`reload` 只增加"内存与磁盘重新对齐"，不扩大可读数据面；`cross-window` 动作的跨窗口刷新断言依赖它。
- 后续若要收窄该权限，需把跨窗口刷新改为事件推送并重写 `cross-window` 断言，属独立任务，不在本轮回滚。

## 证据与回执（2026-09-28）

- 桌面发行 E2E（macOS, aarch64, debug 二进制 + 隔离 profile，WebView）：`npm run ops:ai-release-e2e` → `ALL CHECKS PASSED`；fresh 6/6、configure 82/82、restart 19/19、cross-window 6/6、backup 7/7、cleanup 3/3，外加编排层检查（fixture Authorization 存在性 / 旧 Key 拒绝 / Coding 发现路径 / 逐 token secret 扫描 stdout、报告与隔离 HOME 等）。脱敏报告：`local/e2e/ai-release-e2e/<timestamp>/report.{json,md}`（本机保留，不入库）。
- 阶段审查收口（approve_with_suggestions）：secret 扫描从单一 fixture token 扩展为 fixture 导出的全部合成 token（`AI_LOOPBACK_FIXTURE_SECRET_TOKENS`：当前 + 轮换旧 Key），并新增报告本体扫描与 `meta.secretsScanned`（只含 token id）；契约测试同步锁定（扫描循环来源、三处扫描域、token 值不出现在编排脚本、观察日志不含旧 Key）。
- 从 scrubbed PATH 的新 shell 复跑通过（验证 cargo PATH 自修复与退出码 0）；`tauri.conf.json` 在成功、失败路径均恢复（`git status` 干净）。
- 契约测试：`ops/ai-loopback-provider-fixture.test.mjs`（29 例，含旧 Key 不进观察日志）、`ops/run-ai-release-e2e.test.mjs`（15 例：动作顺序、失败矩阵 ↔ 0089 修复方向对齐、fixture 场景清单、逐 token 扫描与报告字段等编排脚本静态契约）；`src/ai/ai-credential-store.test.ts` 新增 2 例边界容忍。
- Rust：`cargo test --lib` 446 passed / 13 ignored（含新增 `model_discovery_config_accepts_frontend_wire_tags`）。
- 其余门禁（npm test / build / docs / submodules）见提交前记录。

## 长期结论回填

- [ai-provider-configuration.done.md](../../architecture/ai/ai-provider-configuration.done.md)：`/models` 发现 wire tag 修复与发行门禁现状。
- [ai-credential-boundary.done.md](../../architecture/ai/ai-credential-boundary.done.md)：非设置窗口 bootstrap 对 refs 枚举边界拒绝的容忍语义。
- [docs/ops/release-checklist.md](../../ops/release-checklist.md)：发行硬门禁与报告要求。

## 收尾记录（2026-10-26）

- 验收证据：macOS arm64 与 Windows x64 两份完整回执（各 16 动作 439 项 + 107 项编排检查，secret 扫描 0 泄漏），Windows 回执 SHA-256 `4f3928aa…2c287` 且为干净提交 `fa7adfab` 构建；摘要见「证据与回执（2026-10-26 故障注入轮）」与[故障注入验收报告](../../material/reports/ai-persistence-fault-injection-2026-10-26.md)。
- 维护者接受交付，并一并签收 [ZP-2026-0085](./ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md) 的安全边界与 `store:allow-reload` 权限扩张。
- 不在本任务范围、发布说明须声明的：安装器级安装 → 卸载 → 重装链路、GUI 键盘自动化、真实 Provider（后者只作可选补充证据）。
- 后续：正式发行按 [release-checklist](../../ops/release-checklist.md) 执行；DComp 不在默认门禁。
