ID: ZP-2026-0161
Kind: feature
Priority: P1
Title: Gitea 首发与后续 GitHub 发行源接入
Owner: qzq
Created: 2026-11-01
Updated: 2026-11-23
Scope: release-distribution, updater, release-tooling
Source: 用户准备正式发行，希望先使用自有 Gitea，后续再接 GitHub，避免首发依赖 GitHub 的国内可达性
Related: ZP-2026-0166, docs/tasks/done/ZP-2026-0112-desktop-release-and-update-strategy.md, docs/ops/release-checklist.md, docs/ops/update-test-channel.md

# Gitea 首发与后续 GitHub 发行源接入

## 当前交接摘要

- 2026-11-22：维护者授权按发行清单完成首次正式发行。首个 `0.2.2` 发布后发现 macOS bundle 未通过严格签名校验，按不可覆盖旧版本的规则生成并发布修正版 `0.2.3`。旧版本 Release 页面已标注由 `0.2.3` 取代，资产保持不变。
- `QZQ/z-pet-releases` 已确认为公开仓；`v0.2.3` 公开 Release 和 stable `latest.json` 均可匿名读取。stable 当前版本为 `0.2.3`，来源 commit 为 `1af1c052cdd42247e25a58759510cbca71967491`，完整发行回执见 `local/release/receipts/0.2.3-2026-11-22T03-25-27-284Z.json`。
- README 下载入口已指向公开 Releases 页面。macOS `0.2.3` 包的 `codesign --verify --deep --strict` 通过，签名为 ad-hoc，bundle 含 93 个封装资源。
- Windows `0.2.3` AI 发行 E2E 通过，16 个动作、443 项检查，secret scan 完整。Windows 验收机的脱敏报告在 `local/e2e/ai-release-e2e/2026-11-22T04-59-09-276Z/report.md`。
- Windows 从公开 `0.2.2` NSIS 包安装后，通过 stable 源应用内更新到 `0.2.3`，显式安装与重启回执均为 `0.2.3`。隔离 profile 的 1,782 个文件、聊天库、偏好、技能注册表和 2 个 pet image 文件更新前后逐字节一致；原用户 profile 的 1,782 个文件也保持一致。每进程网络代理将非本地流量限制到本地拦截器并让 `qzq.zone` 直连，成功更新期间没有 GitHub 请求。随后断开源并确认 `manifest-request` 可重试，手动重试会再次发起单次请求，应用在 30 秒观察期内保持运行且未自动循环。
- `npm test`、`npm run build`、`npm run docs:check`、`cargo test --lib --manifest-path src-tauri/Cargo.toml app_update`、feed fixture 和正式 Release 匿名校验均通过。macOS 验收主机上的 `ops:ai-release-e2e`、`ops:ai-persistence-e2e` 与 `ops:preferences-e2e` 均通过。
- macOS 实际更新已完成：从公开 `0.2.2` DMG 挂载的 `0.2.2` 基线出发，stable 源下载并安装 `0.2.3`，隔离 HOME 中的 `app-update-installed.json` 记录 `0.2.3`，预置数据哨兵保持不变，更新后的 bundle 继续通过严格签名校验。macOS 验收主机证据摘要见 `local/e2e/ai-release-e2e/macos-0.2.3/desktop-summary.md`。
- 2026-11-22 至 11-23，在 Windows 正式安装的 `0.2.3` 上补验了失效 JSON、包下载 HTTP 404、持续低速三个场景。三类错误都显示「重试」，手动操作各只发一次请求，原应用进程持续可用，恢复正式源后显示「已是最新版本」。GitHub 镜像与双源更新继续归属 [ZP-2026-0166](../ready/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md)。

## 目标与范围

1. 用户可以不登录 Gitea，打开发行页、阅读说明并下载正确平台安装包；应用内更新无需账号、token 或 GitHub 网络。
2. 发布者按固定版本与 commit 生成一份资产清单，完成构建、签名、上传、匿名回读和更新清单推进；中断后可以安全续跑。
3. 保留现有 updater 公钥、应用 identifier、数据目录、平台范围和安装交互；接入 GitHub 时复用同一批签名资产及旧客户端更新路径。
4. 首发范围仍是 stable、macOS Apple Silicon 与 Windows x64 NSIS；不顺带引入 Linux、Intel Mac、MSI、自动发布、用户自定义更新源或新的源选择 UI。

本任务的“无 GitHub 依赖”指已经构建并签名的候选资产的分发、安装和更新。构建依赖获取不在此保证范围内，例如当前受管 Python 下载仍引用 GitHub；离线构建或构建依赖镜像化需另立范围。

本任务不把源码仓改公开，不改分支保护、CI Secret、正式发布设置或签名密钥。首次公开发行仓、正式 Release 和 stable 清单推进属于维护者确认的执行动作；开发、dry run、隔离测试与可审阅的发布计划先完成。

## 当前事实与开发入口

2026-11-02 开发复核时，Gitea 1.27.3 支持匿名仓库检索与公开仓读取，stable 的 `latest.json` 返回 404。首次发行后，独立的公开发行仓已承载实际资产，stable 清单已公告 `0.2.3`。

| 范围 | 当前事实 | 交付与覆盖 |
| --- | --- | --- |
| 发行文档 | [release checklist](../../ops/release-checklist.md)、[测试通道](../../ops/update-test-channel.md) 已按单源首发改写 | `v0.2.3` 回执已生成，README 下载入口指向公开 Releases 页面；macOS 验收主机桌面门禁与实际包更新已完成 |
| 客户端源 | [tauri.conf.json](../../../src-tauri/tauri.conf.json) 的 `plugins.updater.endpoints` 只有一个自有 stable 清单；[app_update.rs](../../../src-tauri/src/commands/app_update.rs) 的 `DEFAULT_UPDATE_ENDPOINTS` 同值兜底 | Windows 与 macOS 已通过实际包单源更新验收；Windows 正式安装版实测了源不可达、清单解析失败、包下载 HTTP 404 和持续低速后的重试 |
| 发布计划 | `ops/release/plans/gitea-first-release.example.json` 是可审阅的计划格式，`validateReleasePlan` 拒绝未知字段与内联凭据 | `QZQ/z-pet-releases` 已公开，`v0.2.3` 与 stable 公告已匿名验收；macOS 验收主机实际包更新验收已完成 |
| 清单生成 | [generate-updater-manifests.mjs](../../../ops/release/generate-updater-manifests.mjs) 接受显式 `--source <id>:<provider>:<url>` 集合，单源合法、零源与重复源失败；旧的 `--github-base-url` / `--gitea-base-url` 仍可用 | 无 |
| 资产 inventory | [release-plan.mjs](../../../ops/release/release-plan.mjs) 覆盖 DMG、updater 包、签名与哈希，并读取 Mach-O / NSIS 内部版本与架构 | Windows 侧的架构只能由计划与回执保证（NSIS stub 恒为 32 位 PE） |
| 验签 | [minisign.mjs](../../../ops/release/minisign.mjs) 用在役 updater 公钥做 Ed25519 校验（`ED` = BLAKE2b-512 预哈希） | trusted comment 的 minisign 全局签名使用 Ed25519ph，Node 不暴露，未独立复算 |
| Gitea 发布 | [gitea-release.mjs](../../../ops/release/gitea-release.mjs) + [publish-release.mjs](../../../ops/release/publish-release.mjs)：draft 复用、同名资产哈希比对、公开后匿名验收、脱敏回执 | 隔离测试仓与 `v0.2.3` 正式发行均已匿名验收 |
| 清单校验 | [verify-updater-feed.mjs](../../../ops/release/verify-updater-feed.mjs) 支持单源、URL 直读与 stable 拒绝 prerelease；旧的目录对模式保留 | 无 |
| 通道发布 | [publish-update-channel.mjs](../../../ops/release/publish-update-channel.mjs) 支持外部资产基址、锁内版本核对、stable 拒绝 partial/prerelease | 无 |
| CI | [.gitea/workflows/ci.yml](../../../.gitea/workflows/ci.yml) 是检查工作流，macOS 验证包用 `--no-sign`；当前无 `.github/` 工作流 | 检查工件不能当正式签名包；首发不依赖恢复 Windows runner |

### Gitea 限制的准确含义

[0112 的 2026-10-30 探测](../done/ZP-2026-0112-desktop-release-and-update-strategy.md#feed-探测gitea-不支持-latestdownload-路由)记录：Gitea 1.27.3 的固定 tag 资产地址可匿名返回 200，`releases/latest/download/latest.json` 返回 404，`releases/latest` 是页面跳转；源码仓匿名不可读。

2026-11-02 复核仍然如此。结论是：Gitea 能承载**不可变版本资产**，不能替代更新清单；匿名客户端需要**公开的发行仓**，`QZQ/z-pet` 私有仓不行。发布适配因此从不依据路径规则拼 URL，只用 API 返回的 `browser_download_url`。

## 目标发行结构

| 职责 | 首期 | 后续 GitHub 接入 |
| --- | --- | --- |
| 源码与开发协作 | 沿用现有源码仓可见性 | 是否同步源码独立决定，不是分发安装包的前提 |
| 人工下载入口 | 单独公开的 Gitea 发行仓及 Release 页；实际仓名为发布参数 | 增加 GitHub Release 页，Gitea 仍可独立访问 |
| 不可变版本资产 | Gitea 固定版本 Release 附件 | 同一批 bytes、文件名和 `.sig` 复制至 GitHub |
| 应用内版本发现 | 保留 `https://qzq.zone/z-pet-updates/stable/latest.json` 作为稳定入口，清单中包 URL 指向公开 Gitea 版本资产 | 保留自有入口为主源，在新客户端配置中加入 GitHub feed 为唯一镜像 |
| 受控测试 | 沿用隔离测试通道；涉及 Gitea 时使用专用测试仓 / 测试 Release | 增加双源故障注入，不借正式源试错 |

固定 feed 是 Gitea 发行源的发现层，不计为另一个独立镜像。若 Gitea 与静态 feed 同域名 / 同机器，它们共享故障范围；首期只消除对 GitHub 的依赖，不承诺国内所有网络都能访问。

首期客户端目标列表仅含上述自有 stable endpoint。不要预先塞入尚无清单的 GitHub URL；不要把 Gitea Release API JSON、发行 HTML 页或固定版本的 `latest.json` 当作长期更新入口。Release API 只用于发布工具；客户端继续消费 Tauri 格式静态 JSON。

静态 feed 的 `platforms[平台].url` 使用 Gitea 返回且验证过的持久资产地址；不得保存短期签名下载链接或带发布凭据的 URL。URL 若经重定向，验收覆盖完整匿名下载链与 HTTPS。复用旧静态目录时保留已有版本资产，迁移清单不等于清空目录。

### 版本与资产合同

- 一个候选发行固定 `version`、源码 commit、构建目标、应用 identifier、updater 公钥身份、版本说明与完整资产 SHA-256；公开发行仓与源码仓分离时，记录真实源码 commit，不假定两个仓的 tag 指向同一 Git 对象。公开内容只包含可披露的信息。
- stable 只接受正式 semver，不允许 `-test.*` / 其他 prerelease；测试通道按现有下一个补丁 prerelease 规则运行。版本高低使用 semver，不比较字符串。版本推进由显式计划决定，不自动猜下一个版本。
- macOS 必备首次安装 `.dmg`、updater `.app.tar.gz` 及其 `.sig`；Windows 必备 NSIS `.exe` 及 `.sig`，同一个 `.exe` 同时承担首次安装与更新。正式资产名含版本和架构，拒绝 MSI、混版本、缺平台、缺签名及测试配置混入。
- 产物准备继续包含随包 Pi 与受管 Python，遵守现有发行 checklist；文档或 CI 检查通过不能替代安装包完整性验收。
- `.sig`、哈希清单与发行说明随资产一起保存；哈希用于一致性核对，不能替代用在役公钥进行密码学验签。延用当前 `requireSignedVersion` 边界，不在本任务未经签名产物验证就开启它。
- 同一版本资产不可覆盖为不同 bytes。名称规范化与签名步骤顺序固定，上传后的重试不得重新打包或重新签名；Gitea/GitHub 复制同一份签名文件。纠错发布使用新版本。

## 分步交付与验收

### A. 发布计划与匿名访问预检

- [x] 定义可审阅的本地发布计划：来源 ID / provider、Gitea 服务基址（含部署子路径）、发行仓、tag、源码 commit、版本、资产清单、stable feed 地址、签名身份和发布说明。配置中只记录凭据引用，不存 token、私钥或密码。→ `ops/release/release-plan.mjs` 校验 `ops/release/plans/gitea-first-release.example.json` 的格式；未知字段与 `token` / `password` 等内联字段直接失败。
- [x] 默认使用单独公开发行仓，保留源码仓当前可见性；先用占位参数完成 dry run，维护者决定实际公开仓及发布身份后再执行外部创建或变更。不得在发现匿名 404 后自动改源码仓可见性。→ 首发使用独立公开仓 `QZQ/z-pet-releases`，源码仓可见性保持不变。
- [x] 对实际 Gitea 版本核对创建 / 查询 Release、上传附件、draft / 发布行为和匿名下载契约；用专用测试仓验证 API 返回的 URL，不凭 GitHub 路径规则拼接。→ 1.27.3 实测：`POST` 建 draft、`POST .../assets` 上传、`PATCH draft:false` 公开、draft 阶段匿名 404 / 公开后 200；附件大小限制未拦 72MB 包；API 对已公开资产返回 `releases/download/<tag>/<name>`，探测阶段曾见 `/attachments/<uuid>`，因此实现逐资产采用 API 返回值、不再预测路径。
- [x] 以无 Cookie、无 token 的全新客户端检查发行页与测试资产；不能把发布账号下的成功请求当作公众可用。部署登录限制、附件大小限制、重定向和 HTTPS 均纳入检查。→ `--check-anonymous` 只读预检线上 1.27.3；探测阶段匿名发行页 200、draft 阶段附件 404；隔离验收中匿名拉取 4 个附件并逐字节核对 SHA-256 与 minisign 签名。

**交付**：一个可复现的发布计划 / dry-run 回执与匿名访问预检结果；正式执行所需的仓、版本和权限条件明确。

### B. 单源清单与统一资产准备

- [x] 从现有三份 release 脚本提取必要的共享资产选择、命名、semver、签名结构与哈希逻辑；不引入通用插件系统。来源区分 `id` / `provider` / 资产基址，不再用 `gitea` 字段同时暗指静态存储和 Gitea API。→ `release-plan.mjs` + `minisign.mjs`，三份脚本改用共享实现。
- [x] 生成与校验入口接受显式启用的源集合：首期一个 Gitea 来源合法；未启用 GitHub 不要求仓库、URL、凭据或网络。零源、重复源与不支持的配置明确失败。→ `--source <id>:<provider>:<url>`（校验入口为 `--feed <id>=<dir|url>`），旧参数保留为迁移路径。
- [x] 扩展资产 inventory 覆盖 DMG、updater 包、签名、校验文件和说明；确认二进制内部版本 / 架构与计划一致，不能只靠文件名。保留 source commit 与构建回执关联。→ Mach-O `Info.plist` + cputype、NSIS 版本字符串表、macOS 上额外用 `hdiutil` 比对 DMG 内可执行文件 SHA-256。
- [x] stable 强制双平台且禁止 partial / prerelease；`--allow-partial-platforms` 仅允许测试通道。保留默认 dry run，不降低签名、HTTPS、版本方向与同名资产冲突检查。
- [x] 静态清单发布支持已经验证过的外部版本资产 URL；复用现有 staging、远端锁和原子替换逻辑，测试通道的原有静态包发布仍可用。公开 feed 的 package URL 不再强制与 feed 同一目录。→ `stageChannel({ artifacts })` 的每个 artifact 可带显式 `url`（优先于静态基址），并校验 https、无 query、无内联凭据。

**交付**：单源本地完整校验通过、GitHub 零依赖；已有双源 fixture 与受控通道回归仍通过，stable 缺任一平台必失败。

### C. Gitea Release 发布与失败恢复

- [x] 在 `ops/release/` 增加小型 Gitea 发布适配，凭据仅用于受控发布进程，日志脱敏；默认 dry run，只有显式 apply 执行外部写入。仅处理计划指定仓、tag 和资产，不自动改仓设置。→ `gitea-release.mjs` 只接受 `server/owner/repo/tag`；token 只从环境变量读取，错误信息经 `redactSecrets`。
- [x] 按仓 / tag 查询并复用现有 draft，未存在时创建；创建超时先查结果再重试。固定候选版本及来源回执，避免一次重试生成多个 Release。→ `ensureRelease` 只按 tag 查询，重跑同一计划不会新建第二个 Release。
- [x] 同 tag 已公开时，验证候选身份和全部资产 hash 一致后复用，从匿名校验 / feed 等未完成阶段继续；不重建、不退回 draft、不补改已公开版本内容。身份或内容冲突停止，缺损已公开版本按新版本纠错处理。
- [x] 同名已存在资产先校验内容：哈希一致可复用，内容不同立即停止；仅 draft 的缺失资产可补传。不删除或覆盖已公开的不同内容资产来“修复重试”。
- [x] 所有平台安装包、updater 包、签名、校验文件与说明准备齐全后完成 draft 校验；允许发布后，公开 Release，再做匿名完整下载与哈希 / 签名验证。公开后任何资产失败均不推进 stable。
- [x] 匿名验收通过后才原子替换 stable `latest.json`；清单发布同样加锁，更新前检查当前公告版本未被其他发布者推进。并发较旧计划不得把清单倒退。→ 远端脚本在 `flock` 之后读取 live 清单版本并与计划 `currentVersion` 比对。
- [x] 发布后从公网匿名回读完整清单，并按它的两个平台 URL 下载实际文件、核对 hash / bytes 与签名；仅比较 `version` 或收到 HTTP 200 不算成功（登录页也可能是 200）。
- [x] 输出持久、脱敏回执：版本 / commit、仓与 Release 身份、资产 URL / hash、旧新 feed 摘要、每阶段状态、匿名回读与验签结果、未覆盖范围。token、测试通道随机段和用户数据不入回执。→ `local/release/receipts/<version>-<stamp>.json`。

**发布顺序**：固定并验证本地资产 → draft / 附件 → draft 完整性 → 经确认公开 Release → 匿名回读全部必需资产 → 原子推进 feed → 公网回读 feed 与包 → 记录回执。Gitea 发布和 feed 更新不是跨系统原子事务。原子替换前失败保留旧 feed，并记录 Release 已公开但更新尚未公告的状态；替换后回读失败或执行确认丢失时，记录“已推进 / 状态待核实”，先核对远端实际版本与清单 hash，再从相应阶段恢复，不能假定旧 feed 仍在线。

**交付**：在隔离测试仓 / 通道完整发布一次；上传中断、重复执行、公开后回读失败和 feed 写入失败可恢复，原子替换前后状态有准确回执，已引用版本资产仍可用。正式 Release 的执行回执单列，不以测试回执冒充。→ 隔离测试仓已完成「只发布、不公告」→「复用已公开 Release 并公告」→「重跑幂等」三段实测，见「隔离测试仓真实验收」。

### D. 客户端单源、迁移与首发验收

- [x] 首发配置改为单一自有 stable endpoint，同步 `DEFAULT_UPDATE_ENDPOINTS`、`src/tauri-config.test.ts` 及 Rust 配置契约测试；保留 `--config` 的测试覆盖能力，正式包禁用不安全 TLS 开关。
- [x] 完全阻断 GitHub 域名的验收网络中，匿名首次下载和应用内“检查 → 下载 → 验签 → 等待确认 → 安装 → 重启”成功；首期配置只有 `qzq.zone` stable endpoint，不包含 GitHub。Windows 0.2.2 → 0.2.3 已在每进程代理隔离下完成且无代理日志命中；macOS 公开 0.2.2 DMG → 0.2.3 的实际更新也已完成。
- [x] 单源不可达、清单失效、包下载失败 / 低速时明确报错且可手动重试，不循环切自己、不自动退出；已安装版本持续可用。Windows `0.2.3` 正式安装版已覆盖四类故障。单源状态机与其余下载边界另有 updater Rust 测试覆盖。见下文 Windows 发行与故障补验记录。
- [x] 核清旧配置包迁移范围。首发前公开发行仓没有已发布的 stable 版本，旧的 `0.2.2-test.*` 包仅用于受控测试且未公开分发，因此没有已分发 stable 客户端需要迁移。双源 GitHub 回退由后续任务 ZP-2026-0166 承接。
- [x] 两平台从实际下载的安装包首次安装，再从明确的较低版本经新源更新；记录自动重启、版本和数据连续性。Windows 使用公开 0.2.2 NSIS 包完成首次安装并更新到 0.2.3，1,782 个文件逐字节一致。macOS 使用公开 0.2.2 DMG 建立隔离基线并更新到 0.2.3，安装回执为 0.2.3，预置数据哨兵保持不变，更新后的 bundle 通过严格签名校验。
- [x] 按现有 release checklist 重跑候选 commit 的发行门禁。Windows 与 macOS AI 发行 E2E、macOS 验收主机持久化与偏好桌面 E2E、仓库测试、构建和 updater Rust 测试均通过；正式 Release、匿名 feed 回读和 Windows 正式安装版故障补验均已完成。

**交付**：Gitea 单源具备可独立验收的首发能力。历史 0112 的成功记录仅证明旧链路，不替代本次新源与新包验收。

## 后续 GitHub 接入约定（本次不实施）

2026-11-03 已建立独立任务 [ZP-2026-0166：GitHub 发行镜像与双源更新接入](../ready/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md)，详细准备项、分步交付、验收与回滚在该任务维护。原有约定全部延续：同一签名产物镜像、全部启用源资产验证后才公告、跨站公告中断可恢复、自有 feed 过渡旧客户端、最多一次切源及严格镜像身份校验、保留旧入口。默认自有源优先；改变分流策略需另行决定。

## 验收矩阵与验证入口

| 场景 | 必须观察到的结果 |
| --- | --- |
| 已有完整签名候选资产，没有 GitHub 发行配置 / 凭据且网络阻断 GitHub | 分发 staging、校验、Gitea 发布和客户端更新可完成；无 GitHub 请求，不包含构建依赖获取 |
| 匿名访问发行页与下载直链 | 无登录 / Cookie / token；下载为真实二进制，hash 与签名通过 |
| stable 缺一个平台 / 缺签名 / 混版本 / prerelease / partial | 在发布前阻断，原清单不变 |
| tag 已存在、上传超时、流程重复执行 | 幂等复用；同名异内容拒绝，不重复发布或覆盖资产 |
| 并发发布与旧计划重跑 | 锁和版本复核阻止倒退，不覆盖较新公告 |
| Release 已公开但资产回读或 feed 替换前失败 | 旧 feed 保留；复用身份一致的已公开 Release，从已确认阶段继续 |
| feed 已替换但公网回读失败 / 写入确认丢失 | 记录已推进或待核实，先回读实际版本 / hash，不盲目重发或回退 |
| 失效 JSON / 登录页 200 / 404 / TLS 错误 / 下载中断或持续低速 | 失败可解释、可重试；单源无自循环，当前应用不受损 |
| 文件篡改 / 签名错误 | 验签拒绝安装，不以换源掩盖完整性失败 |
| 相同版本 / 更低版本 / 更高版本 | 按 semver 不更新 / 不降级 / 正常更新；既有测试版本单独记录 |
| 旧客户端主源不可达 vs 主源返回无更新 | 分别验证回退与提前结束，准确记录能自动迁移的范围 |
| macOS arm64 与 Windows x64 | 首次安装、应用内更新、重启和数据连续性均有当前候选包证据 |
| 后续双源（接入任务门禁） | 一次切源、原请求回收、镜像身份一致；双源不同步与坏签名均拒绝 |

现有可复用的本地检查入口：

```bash
npx vitest run ops/release src/tauri-config.test.ts src/update/app-update-service.test.ts src/console/app-update-settings.test.ts
cargo test --lib --manifest-path src-tauri/Cargo.toml app_update
npm test
npm run build
npm run docs:check
```

`ops/release` 现有 89 个用例，覆盖发布计划校验、资产 inventory 与二进制身份、minisign 验签（含篡改与异钥）、单源清单生成、单源 / 双源清单校验、逐资产 URL 的清单发布、远端锁内版本核对与 `already-announced` 幂等、Gitea 适配器（含匿名回退、匿名 JSON 与 HTML 登录页）以及发布编排的恢复路径。

真实发行门禁、签名方式和桌面验收遵循 [release checklist](../../ops/release-checklist.md)。本地全量测试与其他 Agent 协调串行；真实窗口在规定的隔离验收环境运行，DComp 非本任务门禁。个人机器地址、凭据位置、上传 token 和测试通道随机段不写入本任务。

## 本轮实现与证据（2026-11-02）

新增 / 改写的实现：

| 文件 | 作用 |
| --- | --- |
| `ops/release/release-plan.mjs` | 发布计划校验、来源集合、资产 inventory、Mach-O / NSIS / DMG 内部身份 |
| `ops/release/minisign.mjs` | Ed25519 验签（`Ed` 与 `ED`），与客户端的安装前判断一致 |
| `ops/release/gitea-release.mjs` | Gitea Release 适配：draft、附件、哈希复用、匿名下载、逐资产的 API 下载地址 |
| `ops/release/publish-release.mjs` | 发布编排、阶段回执、公网回读 |
| `ops/release/generate-updater-manifests.mjs` | 显式启用的来源集合（`--source`），旧参数保留 |
| `ops/release/verify-updater-feed.mjs` | 单源、URL 直读、stable 拒绝 prerelease |
| `ops/release/publish-update-channel.mjs` | 逐资产 `url`、锁内版本核对与 `already-announced`、stable 拒绝 partial |
| `ops/release/plans/gitea-first-release.example.json` | 可审阅的发布计划格式 |
| `src-tauri/tauri.conf.json`、`app_update.rs`、`src/tauri-config.test.ts` | 单一自有 stable endpoint |

已执行的实际检查（本机，非正式发布）：

1. `npx vitest run ops/release`：7 个文件、89 个用例通过。
2. `cargo test --lib --manifest-path src-tauri/Cargo.toml app_update`：28 个用例通过（含单源配置契约与镜像回退状态机）。
3. 用 `local/release/0112-20261030-final/artifact-dir` 的真实 0.2.2-test.2 包跑 dry run：inventory、`CFBundleShortVersionString` / Mach-O arm64、NSIS 版本表、在役公钥 Ed25519 验签全部通过。
4. 对线上 Gitea 做只读匿名预检：服务版本 1.27.3，`QZQ/test` 匿名可读，目标 tag 无 Release。
5. 隔离测试仓完整发布三段实测，见下节。

## 隔离测试仓真实验收（2026-11-02）

用一次性公开仓与一次性 test 通道，把 0.2.2-test.2 的双平台真实包（`z-pet_0.2.2-test.2_aarch64.app.tar.gz` 72.9MB、`z-pet_0.2.2-test.2_x64-setup.exe` 51.9MB）完整发布一次。macOS 平台该构建没有 `.dmg`，因此按测试通道用 `--allow-partial-platforms` 放行（stable 不接受这种组合）。

| 段 | 命令 | 观察到的结果 |
| --- | --- | --- |
| 1 | `--apply --skip-feed` | 建 draft → 上传 4 个资产 → draft 完整性校验 → 公开 Release → 匿名逐资产下载、SHA-256 与签名核对通过；feed 保持 404，回执记 `complete: false` 并写明「已公开但未公告」 |
| 2 | `--apply` | 复用已公开 Release（无重复上传）→ 匿名验收 → 远端锁内推进 test 清单 → 公网回读清单并下载两个包核对 |
| 3 | `--apply` | `gitea-release: reused-published`、`gitea-assets: reused`、`feed-published: already-announced`、`anonymous-feed: verified`，`complete: true` |

第 3 段的脱敏回执要点：清单 `sha256 cbc6c635…`（本地 staged 文件 → 远端 `latest.json` 一致）；darwin-aarch64 `90fb7fbd…`、windows-x86_64 `ea73ff70…` 与线上字节一致；在役公钥 `c8e60a3a127e4ada` 验签通过；发布适配记录的资产 URL 是 `https://qzq.zone/gitea/<owner>/<repo>/releases/download/<tag>/<name>`。

本轮实测暴露并修复的两个问题（前一个是第 2 段真实链路直接触发的崩溃，单元测试此前覆盖不到；后一个是为续跑提前改的语义，第 3 段验证）：

1. `GiteaReleaseSource.anonymousJson` 从 `anonymousDownload` 的结果里取 `headers`，而后者只返回 `{ bytes, contentType }`，导致公开回读阶段抛 `Cannot read properties of undefined (reading 'get')`——第 2 段已经把清单推上去了却崩在回读。已改为传回 `headers` 并直接用 `contentType`，同时补了匿名 JSON / 非 JSON 响应的用例。
2. 同一计划重跑时远端脚本把「live 版本已等于目标版本」当作冲突。改为识别为自己已公告（`already-announced <version>`）并以 0 退出，发布侧据此记 `feed-published: already-announced`，仍继续公网回读。

清理（用后即删，不留可复用的测试面）：删除临时 Release 与公开测试仓（匿名访问已 404）、删除 test 通道目录（`test/<随机段>/`）、删除 `access_token` 表中两个测试 token 行与本地 token 文件、删除本地临时计划 / staging / 回执 / 日志。当时的测试与 stable 目录均为空。

回执文件本身已随清理删除，持久摘要即本节；正式发行时重新生成的回执才是发行证据。

## 正式首发执行与 Windows 验收（2026-11-22）

### 正式发行

- 公开发行仓：[`QZQ/z-pet-releases`](https://qzq.zone/gitea/QZQ/z-pet-releases)，Gitea API 的 `private` 为 `false`。公开页面为 [`v0.2.3`](https://qzq.zone/gitea/QZQ/z-pet-releases/releases/tag/v0.2.3)，stable 更新源 `https://qzq.zone/z-pet-updates/stable/latest.json` 当前公告 `0.2.3`。
- `0.2.3` 源码 commit 为 `1af1c052cdd42247e25a58759510cbca71967491`。发布计划将 `currentVersion` 从 `0.2.2` 推进到 `0.2.3`；脱敏完整回执为 `local/release/receipts/0.2.3-2026-11-22T03-25-27-284Z.json`。
- macOS Apple Silicon `.app.tar.gz`、`.sig`、`.dmg` 与 Windows x64 NSIS `.exe`、`.sig` 共五个 Release 附件已匿名下载验收。`publish-release.mjs --check-anonymous` 再次通过。
- 对已发布 `v0.2.2` 的 macOS app bundle 缺少完整 ad-hoc sealing 的问题，按新版本纠错发布 `0.2.3`，并在 `v0.2.2` 的公开说明中加入取代提示。没有覆盖旧版本资产。
- README 已提供公开 Releases 下载入口。`0.2.3` App bundle 在 macOS 上通过 `codesign --verify --deep --strict`，报告 `Signature=adhoc`、`Identifier=com.qzq.zpet`、`arm64` 与 93 个封装资源。

### Windows 发行验收

- Windows 0.2.3 AI 发行 E2E 在Windows 验收主机的交互用户 session 中通过，共 16 个动作、443 项检查，secret scan `complete=true`，构建 commit 为 `1af1c052cdd42247e25a58759510cbca71967491`。脱敏报告保存在Windows 验收机 `local/e2e/ai-release-e2e/2026-11-22T04-59-09-276Z/report.md` 与 `report.json`。
- 使用公开 `0.2.2` NSIS 包建立较低版本基线后，稳定源检查到 `0.2.3`；下载完成状态为 `ready`，随后显式调用安装并重启。重启后的 `app-update-installed.json` 为 `0.2.3`，启动进程与安装文件版本均为 `0.2.3`。
- 更新测试进程使用隔离 `HOME` / `LOCALAPPDATA` 与仅允许 `qzq.zone` 直连的代理配置。更新完成时代理没有任何请求记录，GitHub 不在 bypass 列表。隔离副本中 1,782 个源数据文件逐一比对，全部 SHA-256 相同；聊天库、偏好、技能注册表与 2 个 pet image 文件均一致。原始用户 profile 的 1,782 个文件在测试前后同样逐字节一致。
- 另一轮将源请求路由至本地 502 拦截器。应用返回 `manifest-request` / `retryable=true`，当前版本 `0.2.3` 仍运行；明确重试再次发起单次请求，随后 30 秒代理请求数不再增加。
- 测试结束后移除了隔离数据和临时计划任务，恢复了原有 `0.2.3` 安装目录与卸载注册信息。Windows `ops:ai-persistence-e2e` 与 `ops:preferences-e2e` 明确拒绝非 macOS 平台，本次改由macOS 验收主机门禁覆盖。

### macOS 发行验收

- macOS 验收主机 release worktree 在 commit `1af1c052cdd42247e25a58759510cbca71967491` 上通过 `ops:ai-release-e2e`，本轮报告见 `local/e2e/ai-release-e2e/2026-11-22T15-56-27-687Z/report.{md,json}`。完整动作覆盖 fresh、model pool、configure、restart、cross-window、backup、connection-entry、四类故障注入与 cleanup。
- `ops:ai-persistence-e2e` 通过保存、冷启动读回、credential ref、model、configuration、native credential lookup 和隔离 `ai-settings.json` 检查。`ops:preferences-e2e` 通过 packaged read/write、revision CAS、cross-window propagation、dev-origin readback 和隔离 AppLocalData 检查。
- 公开 `0.2.2` DMG 挂载后包内版本为 `0.2.2`。临时隔离安装从 stable feed 检查、下载、验签并安装 `0.2.3`，更新后的 bundle `CFBundleShortVersionString` 为 `0.2.3`，`app-update-installed.json` 为 `0.2.3`，预置数据哨兵逐字节保持一致，`codesign --verify --deep --strict` 通过。

### 通用门禁

`npm test` 通过 5,989 项、1 项 skipped；`npm run build`、`cargo test --lib --manifest-path src-tauri/Cargo.toml app_update`（28 项）、`npm run release:verify-feed:fixture`、`npm run docs:check` 和正式 feed 匿名校验均通过。

## Windows 正式安装版故障补验（2026-11-22 至 11-23，UTC+8）

Windows 验收主机的 Windows x64 交互桌面通过控制台「高级 → 关于 → 应用更新」操作正式 NSIS 安装的 `0.2.3`。安装后的可执行文件与公开 NSIS 内的 payload 逐字节一致，SHA-256 为 `7119033ab1355c4b77f246d75ce7ad1cbb0962c82d92cd3c05f0809763cce8d8`。使用隔离用户数据并关闭周期自动检查。回环代理只接收该进程的更新请求，清单注入使用临时受信证书；包请求仍以原始 TLS 连到正式域名。合成 `0.2.4` 公告只用于进入下载路径，低速流量来自公开 `0.2.3` 签名包。

| 注入 | 控制台观察 | 重试与无循环 |
| --- | --- | --- |
| 清单 HTTP 200，正文为截断 JSON | `error decoding response body`，显示「重试」 | 空闲至少 41 秒无额外请求；点击「重试」仅触发一次清单请求，再现同一错误 |
| 合成清单中的包地址在正式域名实际返回 HTTPS 404 | `Update package request failed with HTTP 404 Not Found`，显示「重试」 | 空闲至少 49 秒无额外请求；重试检查发出一次请求，重新点击「下载更新」也只发出一次包请求并再现 404 |
| 公开 NSIS 包 TLS 透传，代理上限 32 KiB/s | `Update package throughput is 31098 bytes/s`，显示「重试」；客户端在 32.871 秒时主动结束连接，代理已传 1,005,288 字节 TLS 流量，早于 45 秒兜底断开 | 空闲至少 59 秒无额外请求；恢复正式 feed 后点击「重试」，一次检查成功并显示「已是最新版本」 |

- 代理记录了实测过程的 9 次连接，每次操作仅发出一个请求，全部指向 `qzq.zone`。同一桌宠进程直到恢复后仍可操作，关于页一直显示 `0.2.3`；隔离数据哨兵与正式可执行文件 SHA-256 均保持一致，隔离 profile 未生成安装回执。
- 已关闭测试进程与代理，移除临时信任根和叶证书私钥，恢复原 profile。Local 的 1,782 个文件和 Roaming 的 3 个文件均逐文件 SHA-256 一致。正式 feed 和公开发行资产在本轮仅被读取。
- 附带观察：关闭自动检查后，已安装版的初始空闲状态显示「浏览器预览不提供应用内更新」，仍提供可用的「检查更新」按钮。首次手动检查后，状态行会按实际结果刷新。
- 本机脱敏原始证据在 `local/e2e/0161-windows-faults/proxy-trace.jsonl` 与 `local/e2e/0161-windows-faults/desktop-MCSXt7/report.json`；原始文件留作本轮复核，持久证据为上文记录。代理事件使用 UTC，正式实测连接 ID 为 3–11。

## macOS 验收主机复验（2026-11-23）

- 当前macOS 验收主机为 macOS 27.2 arm64。`npm run ops:ai-release-e2e` 在当前 checkout `c86063bb94db8cd33495a1ec7d420ea84b527173` 通过，16 个动作和 443 项检查全部通过，包含模型池、跨窗口、备份、四类故障注入、清理和完整 secret scan。报告为 `local/e2e/ai-release-e2e/2026-11-22T15-56-27-687Z/report.{json,md}`。
- `npm run ops:ai-persistence-e2e` 通过保存、冷启动读回、credential ref、model、configuration、native credential lookup 和隔离 `ai-settings.json` 检查。`npm run ops:preferences-e2e` 通过 packaged read/write、CAS revision、cross-window propagation、dev-origin readback 和隔离 AppLocalData 清理。
- 当前 stable feed 匿名回读为 `0.2.3`，只含 `darwin-aarch64` 与 `windows-x86_64`，两个包 URL 均为公开 Gitea 固定 tag 地址。`v0.2.3` Release 为公开、非 draft、非 prerelease，API 返回五个附件。
- 公开 macOS updater 包下载 72,899,128 bytes，SHA-256 为 `3bf38572f602d427154ad238b85eb673cc54766f41d76e93955c89056a782b3a`。使用当前 updater 公钥验签通过，算法 `ED`，key id `c8e60a3a127e4ada`。公开 DMG 下载 73,035,628 bytes，SHA-256 为 `c3c63e6df7dc564c78c61ef4123a1ea8eec986221913096e2d27923e882f5748`。
- DMG 在macOS 验收主机只读挂载后，包内 `CFBundleShortVersionString=0.2.3`、identifier `com.qzq.zpet`、主可执行文件为 arm64；`codesign --verify --deep --strict` 通过，签名为 ad-hoc，Sealed Resources 为 93 个文件。验收结束后已卸载 DMG。
- 本轮通用门禁为 `npm test` 5,988 passed / 2 skipped（418 files）、`npm run build`、`npm run docs:check`、`npm run release:verify-feed:fixture` 和 `cargo test --lib --manifest-path src-tauri/Cargo.toml app_update` 28 passed / 0 failed。仅出现既有 Rust 可见性 / dead_code 警告和 Vite 大 chunk 警告。

## 风险、回滚与文档收尾

- **发行与源码可见性混淆**：发布适配仅访问指定发行仓。公开仓创建 / 可见性和发布权限变更按仓库治理由维护者确认；PR 写明变化，不擅自开放源码或扩大 token 权限。
- **网络与容量**：实施预检记录附件大小限制、磁盘 / 带宽容量和真实网络下载结果；“自有域名”不等于天然国内加速，遇到问题保留诊断证据后决定部署调整。首次上传前须确认 Gitea 附件大小限制高于最大的 DMG / NSIS 包。
- **撤回与回滚**：保留旧清单和所有仍被受支持客户端引用的版本资产。尚未推进 feed 的失败直接保留旧公告；需撤回已推进版本时，经确认并在锁内核对当前版本 / 清单 hash 仍与待撤回版本一致后，恢复上一份清单以停止继续分发，不覆盖其他发布者后来推进的版本。已经升级的用户不会因此自动降级，应发布更高补丁版本修复，不能覆盖旧版本 bytes。
- **兼容性**：不轮换 updater key，不改 identifier / 数据目录；源码回滚不等于已安装客户端回滚，不能移除其长期 endpoint。
- **文档回填**：`docs/ops/release-checklist.md`、`docs/ops/update-test-channel.md` 与 `docs/AGENT_NAV.md` 链接首发与 Windows 正式包故障验收记录。README 下载入口指向公开 Releases 页面。
- **证据**：候选 commit、平台、Gitea 部署版本、匿名检查、产物 hash、故障覆盖及剩余风险进入脱敏发布回执；按 `docs/material/README.md` 保存必要的持久摘要，普通截图与原始包不入 Git。

## 规划记录

- 2026-11-23：Windows 正式安装版的三类故障补验通过，收齐 A–D 证据并归档任务。
- 2026-11-22：按维护者授权公开独立发行仓并完成 `0.2.2` 首发；首次发布后发现 macOS bundle 严格签名校验失败，保留 `0.2.2` 资产并发布完整 ad-hoc sealed 的 `0.2.3` 修正版。Windows 与 macOS 发行 E2E、首次安装、stable 更新、数据连续性和单源失败重试通过。
- 2026-11-01：根据用户 Gitea 首发方向建立本任务；核对配置、发布脚本、CI、现有 runbook 与 0112 历史回执。明确单源发行、公开发行仓 / 稳定 feed 分工、分阶段交付及未来 GitHub 迁移约定。实施清单保持未勾选，本轮不代表已经发布。
- 2026-11-02：完成 A–D 的实现部分与本地验收；客户端改为单一自有 endpoint；两份 ops runbook 按实现现状改写。未执行任何 Gitea 写入、正式 Release 或 stable 清单推进。剩余项与所需确认见「剩余项」。
- 2026-11-02（续）：按维护者授权在隔离测试仓跑完整发布三段实测，修掉真实链路暴露的匿名 JSON 回读缺陷与重跑冲突，清理测试仓 / token / 通道目录 / 本地临时资源。stable 依然没有公告，正式发行仍需候选版本构建与双平台桌面验收。
