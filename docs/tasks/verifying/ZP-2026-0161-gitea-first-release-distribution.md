ID: ZP-2026-0161
Kind: feature
Priority: P1
Title: Gitea 首发与后续 GitHub 发行源接入
Owner: qzq
Created: 2026-11-01
Updated: 2026-11-02
Scope: release-distribution, updater, release-tooling
Source: 用户准备正式发行，希望先使用自有 Gitea，后续再接 GitHub，避免首发依赖 GitHub 的国内可达性
Related: docs/tasks/done/ZP-2026-0112-desktop-release-and-update-strategy.md, docs/ops/release-checklist.md, docs/ops/update-test-channel.md

# Gitea 首发与后续 GitHub 发行源接入

## 当前交接摘要

- 2026-11-02：A–D 中不需要外部写入和候选构建的部分已完成。发布链路从「三份各自拼参数的脚本」改成「一份发布计划 → 统一资产 inventory → Gitea 发布适配 → 匿名验收 → 静态 feed 原子推进 → 公网回读」，客户端改为单一自有 stable endpoint。
- 已实现并本地验收：发布计划校验（`ops/release/release-plan.mjs`）、密码学验签（`ops/release/minisign.mjs`）、Gitea 适配（`ops/release/gitea-release.mjs`）、发布编排与脱敏回执（`ops/release/publish-release.mjs`）、单源清单生成与校验、逐资产 URL 的清单发布、stable 拒绝 partial/prerelease、远端锁内的版本倒退保护。89 个 release 脚本测试全绿。
- 已在隔离测试仓完成一次真实完整发布：0.2.2-test.2 双平台包上传到临时公开仓、公开 Release、匿名逐资产下载与验签、test 通道清单原子推进、公网回读全部通过；`--skip-feed` 的半完成状态可续跑，同一计划重跑是幂等（`already-announced`）。测试仓、临时 token、测试通道目录与本地临时计划已清理，见「隔离测试仓真实验收」。
- **尚未执行**：候选版本构建、macOS 与 Windows 首次安装与应用内更新验收、stable 清单推进、公开发行仓与 README 下载入口。这些都需要维护者确认后执行，见「剩余项」。
- 当前线上事实：`/var/www/z-pet-updates/stable/` 为空，stable feed 返回 404，`github.com/QZQ/z-pet` 的 latest 清单同样 404 —— 也就是说还没有任何 stable 公告，首发不存在版本倒退风险。
- 下一步：确定首发版本号并构建双平台候选包，用同一份计划对正式发行仓执行一次 `--apply`，再做双平台安装与更新验收；回填 README 下载入口与正式回执。

## 目标与范围

1. 用户可以不登录 Gitea，打开发行页、阅读说明并下载正确平台安装包；应用内更新无需账号、token 或 GitHub 网络。
2. 发布者按固定版本与 commit 生成一份资产清单，完成构建、签名、上传、匿名回读和更新清单推进；中断后可以安全续跑。
3. 保留现有 updater 公钥、应用 identifier、数据目录、平台范围和安装交互；接入 GitHub 时复用同一批签名资产及旧客户端更新路径。
4. 首发范围仍是 stable、macOS Apple Silicon 与 Windows x64 NSIS；不顺带引入 Linux、Intel Mac、MSI、自动发布、用户自定义更新源或新的源选择 UI。

本任务的“无 GitHub 依赖”指已经构建并签名的候选资产的分发、安装和更新。构建依赖获取不在此保证范围内，例如当前受管 Python 下载仍引用 GitHub；离线构建或构建依赖镜像化需另立范围。

本任务不把源码仓改公开，不改分支保护、CI Secret、正式发布设置或签名密钥。首次公开发行仓、正式 Release 和 stable 清单推进属于维护者确认的执行动作；开发、dry run、隔离测试与可审阅的发布计划先完成。

## 当前事实与开发入口

以下服务器事实为 2026-11-02 复核：Gitea 1.27.3 在线（`https://qzq.zone/gitea/`），匿名仓库检索与公开仓读取可用；`qzq.zone` 的 stable 静态目录为空，`latest.json` 返回 404。

| 范围 | 当前事实 | 本任务缺口 |
| --- | --- | --- |
| 发行文档 | [release checklist](../../ops/release-checklist.md)、[测试通道](../../ops/update-test-channel.md) 已按单源首发改写 | 正式发布回执与 README 下载入口待真实发行后补 |
| 客户端源 | [tauri.conf.json](../../../src-tauri/tauri.conf.json) 的 `plugins.updater.endpoints` 只有一个自有 stable 清单；[app_update.rs](../../../src-tauri/src/commands/app_update.rs) 的 `DEFAULT_UPDATE_ENDPOINTS` 同值兜底 | 真实包上的单源行为验收 |
| 发布计划 | `ops/release/plans/gitea-first-release.example.json` 是可审阅的计划格式，`validateReleasePlan` 拒绝未知字段与内联凭据 | 公开发行仓、tag 与发布身份由维护者确定 |
| 清单生成 | [generate-updater-manifests.mjs](../../../ops/release/generate-updater-manifests.mjs) 接受显式 `--source <id>:<provider>:<url>` 集合，单源合法、零源与重复源失败；旧的 `--github-base-url` / `--gitea-base-url` 仍可用 | 无 |
| 资产 inventory | [release-plan.mjs](../../../ops/release/release-plan.mjs) 覆盖 DMG、updater 包、签名与哈希，并读取 Mach-O / NSIS 内部版本与架构 | Windows 侧的架构只能由计划与回执保证（NSIS stub 恒为 32 位 PE） |
| 验签 | [minisign.mjs](../../../ops/release/minisign.mjs) 用在役 updater 公钥做 Ed25519 校验（`ED` = BLAKE2b-512 预哈希） | trusted comment 的 minisign 全局签名使用 Ed25519ph，Node 不暴露，未独立复算 |
| Gitea 发布 | [gitea-release.mjs](../../../ops/release/gitea-release.mjs) + [publish-release.mjs](../../../ops/release/publish-release.mjs)：draft 复用、同名资产哈希比对、公开后匿名验收、脱敏回执 | 已在隔离测试仓实测；正式发行仓未写入 |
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
- [x] 默认使用单独公开发行仓，保留源码仓当前可见性；先用占位参数完成 dry run，维护者决定实际公开仓及发布身份后再执行外部创建或变更。不得在发现匿名 404 后自动改源码仓可见性。→ 计划格式与 dry run 已就绪；隔离验收用一次性公开仓 `z-pet-release-test` 完成，用后已删除，正式公开发行仓仍待维护者确认。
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
- [ ] 完全阻断 GitHub 域名的验收网络中，匿名首次下载和应用内“检查 → 下载 → 验签 → 等待确认 → 安装 → 重启”成功；断言首期 updater 无 GitHub 请求。（需要候选版本构建与真实桌面）
- [ ] 单源不可达、清单失效、包下载失败 / 低速时明确报错且可手动重试，不循环切自己、不自动退出；已安装版本持续可用。保持活动任务 gate 与数据持久化顺序。（单源无镜像时不切源由 `app_update` 状态机与既有 Rust 测试覆盖；真实包故障注入待执行）
- [ ] 旧配置包仍能通过其已有自有静态镜像升级；验证 GitHub 请求失败后能回退。若旧包主源成功返回“无更新”，不会再查询镜像，不能声称改静态 feed 就能覆盖所有旧包；核清已分发版本，必要时在旧主源提供过渡清单或提供手动安装路径。
- [ ] 两平台从实际下载的安装包首次安装，再从明确的较低版本经新源更新；记录系统安全提示、自动重启与版本、应用数据连续性。候选版本必须高于验收基线，历史测试包高版本不得冒充正常用户升级路径。
- [ ] 按现有 release checklist 重跑候选 commit 的发行门禁；补本任务故障矩阵与发布回执，回填两份 ops 文档及来源导航。只有 A–D 技术验收完成后才转 verifying / done；正式发布是否执行另有明确回执。（两份 ops 文档已按实现现状回填；发行门禁需候选构建）

**交付**：Gitea 单源具备可独立验收的首发能力。历史 0112 的成功记录仅证明旧链路，不替代本次新源与新包验收。

## 后续 GitHub 接入约定（本次不实施）

1. 接入时另建开发任务，复用来源集合与发布回执，增加 GitHub 发布适配。默认保持自有 Gitea 来源优先；是否调整地区策略或主源顺序需要另行决策。
2. 首次接入复制同一版本、同一构建、同一 `.sig`；不在 GitHub 重新编译。已启用的两源必须对同一版本 / target / 签名 / 文件名 / SHA-256 达成一致。GitHub 未启用前其故障不影响 Gitea 首发；启用后不同步应阻止新版本公告，不能静默当作完成。
3. 先准备并匿名验收两边所有版本资产，再推进两份清单。跨站清单无法原子提交，应记录短暂不一致窗口、推进顺序与恢复动作；客户端在窗口内必须拒绝镜像身份不匹配，不能降级。
4. 单源首发包不会仅因服务器新增 GitHub 而自动知道第二源。必须经长期保留的自有 feed 发布一个带新 endpoint 列表的客户端，再验证它的双源切换；不能要求用户先从 GitHub 重装才能获得镜像能力。
5. 保持当前最多一次下载切源的边界：清单错误才继续后源，主源成功报告无更新即停止；包下载失败 / 低速才尝试下一源，version / target / signature 必须匹配，坏签名不会触发网络回退。不要把它描述成“比较所有源并选择最高版本”。
6. 旧自有 endpoint 在所有受支持旧版本迁移完成前持续服务；仅有单源的旧包不能在自有服务整站失联时自动转 GitHub。发行页可提供人工备用下载入口，并记录这段兼容边界。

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

清理（用后即删，不留可复用的测试面）：删除临时 Release 与公开测试仓（匿名访问已 404）、删除 test 通道目录（`test/<随机段>/`）、删除 `access_token` 表中两个测试 token 行与本地 token 文件、删除本地临时计划 / staging / 回执 / 日志。`/var/www/z-pet-updates/test/` 与 `stable/` 现均为空目录。

回执文件本身已随清理删除，持久摘要即本节；正式发行时重新生成的回执才是发行证据。

## 剩余项（需要维护者确认后执行）

1. **公开发行仓与发布身份**：确定仓名与可见性（建议单独公开仓，源码仓保持当前可见性），以及发布 token 的持有方式。本任务不代为创建公开仓、不改任何仓可见性。
2. ~~**隔离测试仓完整发布**~~：已完成，见「隔离测试仓真实验收」；测试仓、临时 token 与本地临时资源均已清理。
3. **候选版本构建**：确定首发版本号（当前 `package.json` 为 0.2.1，stable 从未公告过任何版本），在 macOS 与 `magic` 上按固定 commit 出双平台签名包。
4. **双平台桌面验收**：首次安装、应用内更新、重启、数据连续性；阻断 GitHub 域名后断言首期 updater 无 GitHub 请求。
5. **正式发布与 README 下载入口**：stable 清单是首次推进（当前为空，不存在倒退风险）；公开发行页确定后补 README 下载入口，链接不得指向不存在的页面。

## 风险、回滚与文档收尾

- **发行与源码可见性混淆**：发布适配仅访问指定发行仓。公开仓创建 / 可见性和发布权限变更按仓库治理由维护者确认；PR 写明变化，不擅自开放源码或扩大 token 权限。
- **网络与容量**：实施预检记录附件大小限制、磁盘 / 带宽容量和真实网络下载结果；“自有域名”不等于天然国内加速，遇到问题保留诊断证据后决定部署调整。首次上传前须确认 Gitea 附件大小限制高于最大的 DMG / NSIS 包。
- **撤回与回滚**：保留旧清单和所有仍被受支持客户端引用的版本资产。尚未推进 feed 的失败直接保留旧公告；需撤回已推进版本时，经确认并在锁内核对当前版本 / 清单 hash 仍与待撤回版本一致后，恢复上一份清单以停止继续分发，不覆盖其他发布者后来推进的版本。已经升级的用户不会因此自动降级，应发布更高补丁版本修复，不能覆盖旧版本 bytes。
- **兼容性**：不轮换 updater key，不改 identifier / 数据目录；源码回滚不等于已安装客户端回滚，不能移除其长期 endpoint。
- **文档回填**：`docs/ops/release-checklist.md`、`docs/ops/update-test-channel.md` 已按实现现状改写，`docs/AGENT_NAV.md` 已指向本任务；README 下载入口等公开发行页确定后补。尚未实现的目标不写成事实。
- **证据**：候选 commit、平台、Gitea 部署版本、匿名检查、产物 hash、故障覆盖及剩余风险进入脱敏发布回执；按 `docs/material/README.md` 保存必要的持久摘要，普通截图与原始包不入 Git。

## 规划记录

- 2026-11-01：根据用户 Gitea 首发方向建立本任务；核对配置、发布脚本、CI、现有 runbook 与 0112 历史回执。明确单源发行、公开发行仓 / 稳定 feed 分工、分阶段交付及未来 GitHub 迁移约定。实施清单保持未勾选，本轮不代表已经发布。
- 2026-11-02：完成 A–D 的实现部分与本地验收；客户端改为单一自有 endpoint；两份 ops runbook 按实现现状改写。未执行任何 Gitea 写入、正式 Release 或 stable 清单推进。剩余项与所需确认见「剩余项」。
- 2026-11-02（续）：按维护者授权在隔离测试仓跑完整发布三段实测，修掉真实链路暴露的匿名 JSON 回读缺陷与重跑冲突，清理测试仓 / token / 通道目录 / 本地临时资源。stable 依然没有公告，正式发行仍需候选版本构建与双平台桌面验收。
