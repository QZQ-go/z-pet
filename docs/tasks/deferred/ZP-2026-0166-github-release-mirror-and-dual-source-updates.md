ID: ZP-2026-0166
Kind: feature
Priority: P2
Title: GitHub 发行镜像与双源更新接入
Owner: qzq
Created: 2026-11-03
Updated: 2026-12-07
Scope: release-distribution, updater, release-tooling
Source: 用户确认将 GitHub 第二发行渠道的咨询结论整理为工作计划并提交
Depends-On: ZP-2026-0161（正式启用前完成自有源基线验收；本地开发与隔离验证可并行）, ZP-2026-0190（自有源改为 OSS 资产；阶段 B 的 GitHub 适配与阶段 C 的双源验收在其之后）
Related: ZP-2026-0112, docs/ops/release-checklist.md, docs/ops/update-test-channel.md

# GitHub 发行镜像与双源更新接入

## 当前交接摘要（2026-12-07 搁置）

**2026-12-07 维护者决定搁置本任务（ready → deferred），不再排期。** 立项时（2026-11-03）发行资产在 qzq.zone 主机（约 5 Mbps），GitHub Releases 作为第二源承担兜底与分流。前提现已不成立：

- 资产已迁京东云 OSS 按量计费（[ZP-2026-0190](../done/ZP-2026-0190-oss-release-assets-and-gitea-release-retirement.md)，2026-12-07 办结），匿名实测单连接 6–53 MiB/s，「自有带宽不够」的分流动机消失。
- 故障兜底另有承载：qzq.zone 主机的 updater 应急静态副本、三份离线归档（OSS / m6 / NAS）加 `npm run release:rebuild` 重建路径、OSS 余额告警。
- GitHub 附件对国内用户不可靠，镜像只对海外用户有收益，而当前没有真实用户；Phase A–C 是发行线最大的一块工程，迭代优先。
- 退役不拆代码：`app_update.rs` 的多 endpoint 顺序检查与低速切源逻辑保留（当前只配自有 endpoint）；`asset-source.mjs` 接口 provider 无关，未来加 `github` 实现仍按本任务 B 段的设计走。

**重启触发条件（满足其一即可从 deferred 捡回，计划正文无需重写）**：出现海外或 GitHub 渠道的用户诉求；OSS 出现停服、涨价或限速；国内用户实测 OSS 单连接速度长期低于 updater 128 KiB/s 切源阈值。

以下为搁置前的计划原文（2026-11-03 立项，2026-12-05 按 provider 无关编排更新）：

本任务承接 [ZP-2026-0161](../done/ZP-2026-0161-gitea-first-release-distribution.md) 的后续 GitHub 接入范围。用户希望保留 Gitea 发行渠道，同时利用 GitHub Releases 分发安装包；本轮只建立并提交计划，不实施发布适配、创建外部仓库、配置凭据或执行正式发布。目标与验收已明确，进入 `ready/`，尚无上线日期；实际开工时移动原文件到 `doing/`。

2026-12-01 更新：维护者决定下线 Gitea 发行仓，发行资产改由京东云 OSS 承载，见 [ZP-2026-0190](../done/ZP-2026-0190-oss-release-assets-and-gitea-release-retirement.md)（该任务已于 2026-12-07 办结，Gitea 发行仓已删除）。自该决定起，本任务中的“自有源”指 OSS 资产加 `qzq.zone` 静态清单，不再指 Gitea Release；下文沿用 2026-11-03 的 Gitea 表述，由 0190 的 D 段回填。阶段 B 的 provider 范围与阶段 C 的双源验收在 0190 完成后执行。

2026-12-05 更新：0190 把发布编排改成与 provider 无关（资产源接口在 `asset-source.mjs`，现有 `gitea` 与 `oss` 两个实现），清单里的包地址由 `release-plan.mjs` 的 `assetUrl` 统一推导。本任务的 GitHub 适配因此是在该接口上新增一个实现，而不是改动编排；下表的代码事实按此更新。

交付分三段：先提供 GitHub 人工下载入口，再补统一发布自动化，最后接入应用内双源更新与旧客户端过渡。源码同步与 GitHub Actions 构建不作为前置条件；现有受控环境构建、签名一次，两站分发同一批产物。

当前约定仍是自有源优先、GitHub 备用。它提升故障兜底能力，但正常下载仍消耗自有源的流量（2026-12-05 起是 OSS 的外网下行，按量计费，不再是 qzq.zone 主机带宽）；如果目标是让 GitHub 承担主要流量，需另行确定优先级策略。本计划不默认改为 GitHub 优先、不引入地区分流或用户选源 UI。下一步可先准备参数化发布适配与隔离测试，正式启用所需输入见下表。

## 目标与准备项

用户无需账号即可从任一公开发行页下载正确安装包；启用双源更新后，客户端在已有失败或低速条件下最多切换一次镜像，并保持版本、签名、安装与用户数据连续性。两站对同一版本提供完全一致的签名资产，发布中断可辨识并安全续跑。

| 准备项 | 约束与完成时点 |
| --- | --- |
| GitHub 发行仓 | 确定稳定的 owner/repo、公开发行仓及 tag 规则；可只保存介绍、安装说明、许可证和 Release，源码同步独立决定。公开写入前确定实际仓库，不将示例地址当作真实仓 |
| 候选版本与资产 | 固定版本、源码 commit、应用 identifier、updater 公钥及发布说明；复用 macOS Apple Silicon 与 Windows x64 的完整签名资产，不为镜像重新构建或签名 |
| 发布身份 | 发布端使用仅限目标仓的凭据，配置只记录环境变量名；客户端匿名访问。普通 Release 上传按所需最小权限配置，updater 私钥继续留在现有受控签名环境 |
| 公共资料 | 准备双渠道下载说明、系统要求、平台安全提示和许可证 / 第三方通知；公开内容不含内部凭据、私人路径或日志 |
| 分流目标 | 基础方案沿用自有源优先。若要常态卸载自有带宽，结合目标用户网络实测另行确定 GitHub 优先或其他策略；不阻塞基础镜像开发 |
| 生产基线与执行 | 正式双源启用前完成 0161 的自有源基线验收，盘点已分发版本的 endpoints；维护者确定具体发行仓、版本和执行时机 |

## 当前事实与代码入口

以下为 2026-11-03 的本地代码 / 文档核查，不代表 GitHub 或正式 stable 已部署。0161 已记录隔离 Gitea 测试仓发布成功；候选正式构建与双平台首次安装 / 更新验收仍以其待办和真实回执为准。

| 入口 | 已有能力与缺口 |
| --- | --- |
| [tauri.conf.json](../../../src-tauri/tauri.conf.json) | 正式 endpoints 仅有自有 stable 清单，已有 updater 公钥与更新产物配置；尚无 GitHub endpoint |
| [app_update.rs](../../../src-tauri/src/commands/app_update.rs) | 顺序检查清单，错误才继续后源，成功报告无更新就停止；下载失败 / 低速最多切到下一源，要求 version / target / signature 匹配，坏签名拒绝安装。包地址只要求 HTTPS，不限域名 |
| [generate-updater-manifests.mjs](../../../ops/release/generate-updater-manifests.mjs)、[verify-updater-feed.mjs](../../../ops/release/verify-updater-feed.mjs) | 支持同一签名资产生成多个来源的清单，并核对同版、同签名和同资源名；不等于已支持 GitHub 上传 |
| [release-plan.mjs](../../../ops/release/release-plan.mjs)、[publish-release.mjs](../../../ops/release/publish-release.mjs) | 发布计划的 provider 已有 `gitea` 与 `oss`；发布编排与 provider 无关，逐 source 发布并推进 feed，完成判定仍用 `some`，不能直接作为严格双源编排 |
| [asset-source.mjs](../../../ops/release/asset-source.mjs) | 资产源接口：`authenticated`、`preflight`、`planVersion`、`ensureVersion`、`ensureAssets`、`publishDownloadIndex`。Gitea 实现在 `gitea-asset-source.mjs`，OSS 实现在 `oss-release.mjs`；GitHub 适配在此新增一个实现 |
| [gitea-release.mjs](../../../ops/release/gitea-release.mjs)、[publish-update-channel.mjs](../../../ops/release/publish-update-channel.mjs) | 可复用 draft / 资产哈希 / 匿名回读模式，以及自有静态清单的锁、版本保护、原子替换与同版本改写；GitHub API、清单承载和 latest 推进需独立适配 |
| `.gitea/workflows/ci.yml`（已于 2026-12-07 随 Gitea 自托管 runner 退役移除） | 2026-11-03 时现有 CI 用于检查，`--no-sign` 工件不能代替正式签名包；当时没有 GitHub 工作流。现由 [.github/workflows/ci.yml](../../../.github/workflows/ci.yml) 在 GitHub 托管 Linux runner 上只做测试、构建与文档检查，不产出安装包；镜像上传无需先引入构建工作流 |

## 分步交付

### A. GitHub 人工下载镜像

- [ ] 参数化 owner/repo、tag、版本说明与资产目录；整理可审阅的发布计划和公开资料。正式仓库写入前确认实际目标，在隔离仓验证 GitHub Release 与匿名附件下载契约。
- [ ] 复用同一份 `.dmg`、`.app.tar.gz` 及 `.sig`、NSIS `.exe` 及 `.sig`，附校验文件和版本说明；逐资产比较 bytes、SHA-256 和签名。保持已有 identifier、公钥、平台与文件名约定。
- [ ] 在获准发布的版本上补 GitHub 下载入口和 Gitea 备用入口，说明平台选择及当前 macOS / Windows 签名边界；此阶段不改变应用内更新来源。

**验收**：全新匿名客户端能浏览发行页、下载两平台完整安装包并核对哈希；另下载 updater 包（macOS `.app.tar.gz`、Windows NSIS `.exe`）并以在役 updater 公钥验签，不要求 DMG 另有 updater `.sig`。用户能明确辨别下载渠道。未接入应用内更新前，GitHub 页不能声称已支持双源更新。A 可独立交付，但不代表整个任务完成。

### B. 统一发布自动化与两源一致性

- [ ] 在资产源接口上新增 GitHub Release 适配，并把 `github` 加入发布计划的 `SUPPORTED_PROVIDERS`；复用资产 inventory、密码学验签、版本规则和脱敏回执，保持单来源（OSS 或 Gitea）合法，未启用 GitHub 时不要求其配置、凭据或网络。
- [ ] 实现按 tag 查询 / 复用 draft、缺失附件上传、同名资产哈希比对、公开状态检查和匿名回读；上传超时先查已有结果，同名异内容停止，不覆盖已经公开的版本，纠错使用新版本。
- [ ] 分开“准备并验证所有已启用源的资产”和“公告新版本”两个阶段；两站所有必需资产匿名下载、哈希及签名通过后才推进清单。完成判定覆盖全部已启用源，不沿用单源 `some` 成功判定。
- [ ] 为 GitHub 生成 Tauri 格式 `latest.json`，包 URL 指向固定 tag 的持久附件地址；GitHub 清单入口采用经过隔离验证的 latest asset 路由。记录并验证 Release 公开与 latest 指向的先后关系，必要时显式控制 `make_latest`，不能让上传 / 公开动作意外提前公告新版。
- [ ] 固定两份公告的推进顺序并记录回执。跨站清单无法原子提交：记录旧新版本、清单摘要、各站状态、短暂不一致窗口及恢复动作；任一源未完成不得报告双源发布成功。
- [ ] 覆盖中断、重跑与并发推进：公告前失败保留旧公告；部分公告已推进时先回读真实状态，再续跑或按已验证条件恢复，不能假定两站同时成功或同时失败。持久 URL 可跳转，但不把临时下载签名 URL 或 token 保存进清单。

**验收**：一份计划可重复执行，两个来源对 version / target / 文件名 / signature / SHA-256 一致；各阶段失败有明确回执且可恢复。GitHub 不可达不会影响仍未启用 GitHub 的 OSS 发布；一旦启用，两源不同步必须阻止完成判定及尚未发生的公告推进。

### C. 应用内双源更新与旧版过渡

- [ ] GitHub 清单及其版本资产真实可用后，才在候选客户端中加入第二 endpoint；同步配置兜底和契约测试，不预置空地址。沿用自有源优先和现有最多一次下载切源边界。
- [ ] 通过长期保留的自有 feed 发布带新 endpoint 列表的过渡版本。按实际已分发包的配置验证升级路径；服务器新增 GitHub 不会自动改变旧包配置，旧主源成功返回无更新时也不会查备用源。
- [ ] 在隔离通道验证清单不可达、包下载失败 / 低速、镜像版本或签名不一致、坏签名、两源都不可达与手动重试；当前安装版保持可用，不循环切源、不自动退出、不降级。
- [ ] 用实际 macOS / Windows 安装包完成首次安装及从较低版本“检查 → 下载 → 验签 → 确认安装 → 重启”，核对应用版本与数据连续性。分别验证从自有源升级取得双源能力，以及取得能力后的真实镜像切换。
- [ ] 回填下载入口、发布 checklist、测试通道说明、源优先级与已覆盖旧版本；保留自有 endpoint，直到所有受支持旧版本完成迁移，不把人工重装描述成自动迁移成功。

**验收**：双平台有当前候选包的安装、过渡、切源和数据保留证据；镜像不一致拒绝更新，失败恢复符合既有客户端语义。GitHub 备用能力只在完成真实验收后对外声明。

## 验证与完成标准

| 场景 | 必须观察到的结果 |
| --- | --- |
| GitHub 禁用 / 启用但不可达 | 前者自有源流程独立完成；后者双源发布如实失败或保持可恢复的部分完成状态 |
| 上传中断、重复执行、同名异内容 | 可复用一致资产；不重复建版本，不覆盖异内容，不错误公告 |
| 第二源缺平台 / 缺签名 / 内容不一致 | 资产阶段失败，两份新公告均不推进 |
| 第一份公告成功、第二份失败 | 回执记录实际可见状态；客户端拒绝不匹配镜像，续跑前先回读；不虚报全完成 |
| GitHub Release 公开及 latest 选择 | 覆盖首次 Release 尚无旧 latest 的初始化及后续更新；stable 指针只按计划推进，历史版本补传或 prerelease 不意外抢占；匿名清单和固定版本资产均可用 |
| 主源清单失败 / 主源报告无更新 | 前者继续备用源；后者停止，保持现有语义，不比较所有来源选最高版本 |
| 主包失败 / 低速与坏签名 | 网络失败或低速最多一次切源且原请求回收；签名失败拒绝安装，不用换源掩盖 |
| 旧单源包及新双源包 | 旧包通过原 feed 获得过渡版，新包具备镜像能力；旧包自有源整站失联时保留人工下载路径 |
| macOS Apple Silicon / Windows x64 | 实际安装、更新、重启及数据连续性均有证据，未覆盖场景如实记录 |

实现时先跑 release 工具与 updater 定向测试；提交前遵守仓库门禁：

```bash
npx vitest run ops/release src/tauri-config.test.ts src/update/app-update-service.test.ts src/console/app-update-settings.test.ts
cargo test --lib --manifest-path src-tauri/Cargo.toml app_update
npm test
npm run build
npm run docs:check
git diff --check
```

Rust 测试按实际改动范围执行；正式候选包继续遵守 [release checklist](../../ops/release-checklist.md)，历史测试回执不能代替本次发行门禁。多个 Agent 协调串行跑全量门禁；真实窗口与发行验收按现有宿主 / 隔离约定执行，默认只验 WebView，不把 DComp 加为门槛。本轮计划文档提交只运行仓库通用门禁，不执行实机发行验收。

## 非目标、风险与回滚

- 不同步源码、不迁移代码托管、不建设 GitHub Actions 编译矩阵，不扩大平台范围；后续若需要另定范围。
- 不修改签名密钥、identifier、数据目录、Tauri 权限或发布触发规则；正式发行继续手工决定，提交、合并或 tag 不自动触发生产发布。
- 带宽收益取决于实际源选择。基础备用方案不承诺常态分流比例；地区策略、自动测速竞赛及用户选源 UI 不在本任务。
- 跨站公告存在可见时间窗口，以严格镜像身份校验和可恢复回执控制；保留旧版本资产。撤回公告不会让已升级客户端降级，已安装缺陷需以更高补丁版本修复。
- 首次公开发行仓、正式 Release、生产清单推进或正式发布设置变更，按仓库规则在 PR 中列明目标、风险和回退条件，由维护者确认执行；本轮计划提交不替代这些具体执行决定。
- GitHub 当前附件限制与接口语义须在实施时复核，不把免费带宽表述为服务可用性保证；不将附件上传 Git 历史或 Git LFS 来替代 Releases。

## 资料与收尾

2026-11-03 咨询核对的官方资料：

- [GitHub Releases 与存储 / 带宽说明](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)：当前单附件小于 2 GiB、单 Release 至多 1,000 个附件，无 Release 总大小或带宽用量上限。
- [GitHub latest 附件链接](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)：支持 `/releases/latest/download/<asset-name>`。
- [GitHub Releases REST API](https://docs.github.com/en/rest/releases/releases)：发布权限、draft / prerelease / latest 语义与接口参数以实施时官方契约及隔离实测为准。

完成后将实际验证的发布操作回填到 [release checklist](../../ops/release-checklist.md)，双源测试和迁移边界回填到 [update-test-channel](../../ops/update-test-channel.md)，公开入口回填 README。保留版本、源码 commit、产物哈希、发布阶段和验收范围的脱敏回执；凭据、原始安装包、私人路径和普通截图不入 Git。

A / B 可阶段性交付；实现与自动回归完成后进入 `verifying/`，C 的真实双平台验收及文档回填完成后才进入 `done/`。移动原文件并更新 `Updated`，运行 `npm run docs:index`；0161 的 Gitea 首发验收仍由原任务管理，本任务不冒领其完成状态。
