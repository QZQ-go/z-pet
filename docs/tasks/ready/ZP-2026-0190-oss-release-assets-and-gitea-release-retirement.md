ID: ZP-2026-0190
Kind: ops
Priority: P1
Title: 发行资产迁到京东云 OSS 并下线 Gitea Release
Owner: qzq
Created: 2026-12-01
Updated: 2026-12-01
Scope: release-distribution, updater, release-tooling
Depends-On: -
Related: ZP-2026-0166, ZP-2026-0161, ZP-2026-0112, docs/ops/release-checklist.md, docs/ops/update-test-channel.md, docs/ops/public-source-migration-checklist.md

# 发行资产迁到京东云 OSS 并下线 Gitea Release

## 当前交接摘要（2026-12-01）

2026-12-01 维护者决定：正式安装包与 updater 包改由京东云 OSS 承载，国内的人工下载入口改为 qzq-web 中的下载页（由维护者另行实现，不在本仓库），Gitea 只保留代码托管，`QZQ/z-pet-releases` 下线。updater feed 仍留在 `qzq.zone` 静态目录，客户端不发版、不改 endpoint。

起因是带宽：`qzq.zone` 所在的京东云主机只有 5 Mbps，而 0.2.4 的 macOS `.app.tar.gz` 为 111.3 MB、`.dmg` 为 108.9 MB，单人下满约 3 分钟。`app_update.rs` 的低速切源阈值是 128 KiB/s，约 5 人并发下载就会低于阈值；[ZP-2026-0166](./ZP-2026-0166-github-release-mirror-and-dual-source-updates.md) 接入 GitHub 备用源后，国内用户会被切到时常不通的 GitHub。Gitee 已评估并排除：单附件 100M 上限、开源须人工审核、发行页有防盗链验证码。

本轮只建立任务，未创建 bucket、未上传、未改动任何线上文件或 Gitea 仓库。开工顺序为 A → B → C → D；A 的控制台准备由维护者完成后移入 `doing/`。

## 目标

- 国内用户从下载页拿到的安装包，以及已安装客户端通过 updater 下载的包，都由京东云 OSS 直接提供，不经过 5 Mbps 主机，也不经过 qzq-web 的应用进程或其自建对象存储。
- 同一版本在 OSS 上的资产与现有发布字节、签名完全一致；feed 仍是公告的唯一入口，且始终最后发布。
- 下线 Gitea 发行仓后，live feed 中每个 URL 都可匿名获取，旧客户端的更新路径不中断。
- 发布工具以同一份 release plan 驱动 OSS 上传、匿名回读、清单替换与下载页索引生成，回执可追溯。

## 准备项

| 准备项 | 约束与完成时点 |
| --- | --- |
| Bucket 与域名 | 维护者在京东云控制台创建公读 bucket，绑定下载子域名并配置 HTTPS 证书；子域名由维护者确定。qzq.zone 已过 ICP 备案（维护者 2026-12-01 确认） |
| 上传凭据 | 仅限该 bucket 的 AccessKey，发布配置只记录环境变量名，不落盘、不入回执 |
| Bucket 防护 | 开启版本控制；配置账户余额 / 欠费告警。欠费停服会让国内下载与更新同时中断，这是新的单点 |
| 离线归档位置 | 维护者指定的归档目录，保存资产字节、SHA-256、tag、Release 说明与元数据、删除前的原始 feed；用于验证删除后的发行仓重建 |
| 下载页入口 | qzq-web 下载页的正式 URL 由维护者提供，用于回填 README；页面由维护者在外部仓库实现，任务完成前需完成匿名读取索引与下载验收 |

## 当前事实与入口

以下为 2026-12-01 的核查结果。

| 入口 | 当前状态 |
| --- | --- |
| [tauri.conf.json](../../../src-tauri/tauri.conf.json) | 正式 endpoint 只有 `https://qzq.zone/z-pet-updates/stable/latest.json`；地址已写入已分发的 0.2.4 客户端，不能迁移 |
| live stable feed | 公告 0.2.4，两个平台的包 URL 指向 `https://qzq.zone/gitea/QZQ/z-pet-releases/releases/download/v0.2.4/<文件名>` |
| Gitea 发行仓 | `QZQ/z-pet-releases` 现有 v0.2.2（5 个资产，208.6 MB）、v0.2.3（5 个，205.2 MB）、v0.2.4（5 个，286.2 MB），合计约 700 MB；[ZP-2026-0161](../done/ZP-2026-0161-gitea-first-release-distribution.md) 验收用过的一次性测试仓需一并盘点 |
| [app_update.rs](../../../src-tauri/src/commands/app_update.rs) | `LOW_SPEED_WARMUP` 10 秒、`LOW_SPEED_WINDOW` 20 秒、`LOW_SPEED_THRESHOLD` 128 KiB/s；低于阈值时放弃当前下载并切到下一个 endpoint。代码不限制包 URL 的域名 |
| [release-plan.mjs](../../../ops/release/release-plan.mjs) | `SUPPORTED_PROVIDERS` 只有 `gitea`；source 已有可选 `assetBaseUrl`，可让清单里的包 URL 指向别处；凭据字段只允许环境变量名 |
| [publish-release.mjs](../../../ops/release/publish-release.mjs) | 直接构造 `GiteaReleaseSource`，阶段名写死为 `gitea-release` / `gitea-assets`；流程为 draft → 上传 → 公开 → 匿名下载每个资产 → 原子替换静态 `latest.json` → 公网回读 |
| [generate-updater-manifests.mjs](../../../ops/release/generate-updater-manifests.mjs) | 已支持 `static` provider，包 URL 为 `<assetBaseUrl>/<文件名>` |
| [publish-update-channel.mjs](../../../ops/release/publish-update-channel.mjs) | 清单经 `static-ssh` 发布到 `qzq.zone`，带版本保护（公告版本必须严格高于 `--current-version`） |
| 依赖 | `package.json` 没有任何 S3 / OSS SDK |

## 分步交付

### A. 准备与基线

- [ ] 维护者完成上表中的 bucket、子域名与证书、AccessKey、版本控制与告警。
- [ ] 在隔离前缀实测京东云 OSS 的 S3 兼容接口：SigV4 签名、上传 111 MB 级对象、`Content-Type` 与 `Content-Disposition`、自定义域名下的匿名 `GET` / `HEAD`、`Range` 请求返回 206，以及资产条件创建和索引 `If-Match` / ETag CAS 是否可用。不假设 bucket 默认域名可匿名访问。
- [ ] 盘点 Gitea 上全部 z-pet 发行仓、Release、资产清单与 live feed 当前指向，落成迁移清单。

**验收**：无 cookie、无签名的请求能经下载子域名取回测试对象且响应头正确；Range 请求返回 206；凭据只存在于环境变量。

### B. 发布工具增加 OSS 资产源

- [ ] `release-plan.mjs` 的 `SUPPORTED_PROVIDERS` 增加 `oss`，新增对应配置块（endpoint、bucket、region、prefix、`assetBaseUrl`、凭据环境变量名）。`gitea` 保持为合法 provider 以支持回滚；未启用的源不要求配置或网络。
- [ ] 从 `publish-release.mjs` 抽出资产源接口（规划版本、确保资产、匿名回读、生成资产 URL），新增 OSS 实现。默认用 devDependency 形式的 S3 SDK，不进入运行时依赖；凭据只经环境变量读取。
- [ ] 固定 URL 与对象键映射：`assetBaseUrl` 是自定义域名下与 OSS `prefix` 对应的公开根目录，版本资产对象键为 `<prefix>/<tag>/<文件名>`，对外 URL 为 `<assetBaseUrl>/<tag>/<文件名>`。stable tag 固定为 `v<version>`，并与发布计划及源码 tag 校验一致；所有生成器和发布器调用同一 URL 生成逻辑。
- [ ] 版本化对象按不可变资产处理。上传使用 OSS 已验证的条件创建或等效原子互斥机制，确保并发计划不能在检查后覆盖同名对象。同名同字节可复用，同名异内容必须失败。明确 multipart 中断后的清理与重试行为。`.json` / `.sig` 按文本类型提供，安装包与 updater 包按二进制类型提供并带 `attachment` 的 `Content-Disposition`；版本化对象设为不可变缓存。清单与索引不写入任何签名 URL 或 token。
- [ ] OSS stable 发布顺序固定为：上传 → 匿名回读每个资产并比对 SHA-256 与 updater 签名 → 合并并发布下载页索引 → 原子替换静态 `latest.json` → 公网回读 feed 并按 feed URL 重新下载校验。索引与 feed 都指向已验证资产，feed 始终最后推进。阶段名不再写死 Gitea，回执记录实际 provider。任务归属从计划提供，迁移回执标记 `ZP-2026-0190`；通用发布器不得把所有操作硬编码归入历史任务 `ZP-2026-0161`。
- [ ] 让 `generate-updater-manifests.mjs` 的 `static` provider 与 OSS 资产源使用同一套来源定义，避免两套校验。
- [ ] 测试用假 S3 客户端覆盖：复用、异内容拒绝、并发同名写入、匿名回读不一致时阻断公告、中断续跑与未完成 multipart 处理、dry-run 无外部写入、OSS 未启用时计划仍合法。

**验收**：dry-run 不产生外部写入；`--apply` 在隔离 bucket 或前缀上完整走通；任一资产回读不一致时 live feed 保持原样。

### C. 存量迁移与下线 Gitea Release

- [ ] 把 v0.2.2–v0.2.4 的全部资产按原文件名上传到 OSS，逐个与 Gitea 匿名下载的原始字节比对 SHA-256，updater 包用公钥复验签。
- [ ] 同一批资产完成离线归档并校验通过。归档包含每个资产原始字节与 SHA-256、tag、Release 说明及可重建所需元数据、删除前的 live feed 原件；删除仓库前在隔离仓验证可按归档重建版本与附件。
- [ ] 先生成并发布包含 v0.2.2–v0.2.4 OSS 资产的索引，再改写 live stable feed 的包 URL 为 OSS 地址。Feed 的版本、签名、`pub_date`、说明均不变，只换 `url`。新增显式“同版本改写”路径，必须要求操作者提供预期旧 manifest SHA-256，并在远端锁内重新读取并核对当前版本与旧 manifest 哈希；解析比较新旧清单，除各平台 `url` 外字段必须完全相同。校验通过后在同一锁内原子替换，记录旧新哈希、URL 摘要和结果。并发修改或基线不符时拒绝写入并留失败回执，不绕过现有发布锁。
- [ ] 用 `npm run release:verify-feed` 以 `--current-version 0.2.3` 核对改写后的清单。
- [ ] 真实应用内更新：安装 v0.2.3 后走“检查 → 下载（来自 OSS）→ 验签 → 安装 → 重启”。macOS 与 Windows 各做一次，缺设备时如实记录未覆盖。
- [ ] 维护者确认后删除 `QZQ/z-pet-releases` 及盘点出的一次性测试仓。删除不可逆，属人工执行，脚本不自动完成；执行前复核离线归档可读，并确认隔离重建验证通过。
- [ ] 删除后以全新匿名会话验证 feed 中每个 URL 可下载，旧 Gitea 地址返回 404 属预期。

**验收**：feed 与全部资产可匿名获取并验签通过；Gitea 上不再有 z-pet 发行仓；离线归档可重建 Release；README 与下载入口不再指向 Gitea。

### D. 下载入口与文档回填

- [ ] 固定索引地址为 `<assetBaseUrl>/index.json`，它是唯一的可变索引对象，使用短缓存或要求重新验证。索引按版本降序列出 `version`、`pubDate`、`notes`、`sourceCommit` 与 `assets`（`platform`、`kind` 取 installer / updater、`name`、`url`、`size`、`sha256`）。Windows `.exe` 同时承担 installer 与 updater，在下载页索引中只列一次，`kind` 为 installer。版本 URL 按 B 节规则生成。发布器通过 OSS 已实测可用的 `If-Match` / ETag CAS 更新索引，并记录读取时的基线 ETag；如需采用锁对象，必须具备唯一 owner token、租约期限和过期锁恢复机制，进程中断后不能永久阻塞发布。保留历史版本、按版本去重，并对同版本仅接受相同资产哈希的幂等重跑；发现不同哈希或并发基线变化时拒绝覆盖并留回执。
- [ ] 索引只在该版本所有 OSS 资产完成匿名回读后发布，且先于 stable feed。索引发布失败时不推进 feed。索引成功而 feed 发布失败时保留指向已验证资产的索引，记录部分完成状态并支持从该阶段幂等续跑。
- [ ] qzq-web 下载页只读索引，不手填版本与链接。完成匿名端到端验收，确认页面显示版本与平台、下载按钮指向 OSS，下载文件的大小和 SHA-256 与索引一致。此页面在本任务外部仓库实现，正式 URL 由维护者提供。
- [ ] README 下载地址改为 qzq-web 下载页；GitHub 入口只要求接入 0166 的人工下载阶段 A，不等待 0166 的后续发布自动化与应用内双源阶段。
- [ ] 回填 [release checklist](../../ops/release-checklist.md)：发行流程、“清单里的包 URL 指向 Gitea”等表述、首期 endpoint 说明与旧客户端迁移边界。
- [ ] 回填 [update-test-channel](../../ops/update-test-channel.md)：Gitea 承载版本资产的表述与 `--asset-base-url` 说明。
- [ ] 回填 [迁移检查表](../../ops/public-source-migration-checklist.md)：目标结构中保留 `z-pet-releases` 的条款，以及阶段 9 的发行目标与“Gitea 优先”验收。
- [ ] 更新 [ZP-2026-0166](./ZP-2026-0166-github-release-mirror-and-dual-source-updates.md)：自有源的定义、阶段 B 的 provider 范围、阶段 C 的验收表述。
- [ ] 更新 `docs/AGENT_NAV.md`、`app_update.rs` 顶部注释、`ops/release/plans` 示例与 fixtures 命名、`package.json` 脚本名（如有变化）。

**验收**：`npm run docs:check` 通过；qzq-web 下载页匿名读取索引并能下载校验通过的 OSS 安装包；现行文档中没有把 Gitea 当作发行资产源的表述，历史任务除外。

## 验证与完成标准

| 场景 | 必须观察到的结果 |
| --- | --- |
| OSS 未启用 / 启用但不可达或缺凭据 | 前者计划合法且流程不涉及 OSS；后者如实失败，feed 不推进 |
| 同名同字节 / 同名异内容 | 复用并记录 reused / 失败，不覆盖已公开版本 |
| 并发上传相同对象键 | 相同字节可幂等复用；不同字节最多一个计划成功，其余失败且不覆盖当前对象 |
| 上传中断、重复执行 | 可续跑；公告前失败时 live feed 保持旧版本 |
| 匿名回读与本地字节或签名不一致 | 该源失败，清单不替换，回执记录差异 |
| 改写后的 live feed | 以 0.2.3 为当前版本校验通过；真实应用内更新从 OSS 下载并验签安装 |
| 同版本 feed 并发改写 | 只有旧版本与预期旧 manifest 哈希同时匹配且除 URL 外字段不变时才原子替换；冲突时 feed 原样保留并记录回执 |
| 下载索引发布 | 历史版本不丢失；相同哈希重跑幂等，不同哈希或并发基线变化时拒绝覆盖；feed 始终晚于索引 |
| Gitea 发行仓删除后 | feed 内全部 URL 可匿名下载；旧地址 404 为预期 |
| 删除后的归档恢复 | 可用离线归档在隔离仓重建 Release、tag、说明与资产，并核对字节哈希 |
| qzq-web 下载页 | 匿名页面能读取索引并从 OSS 下载各平台安装包，下载字节与索引哈希一致 |
| 低速切源 | OSS 主源速度高于 128 KiB/s 阈值时不触发；0166 接入 GitHub 后镜像语义不变 |

实现后先跑 release 工具与 updater 定向测试；提交前遵守仓库门禁：

```bash
npx vitest run ops/release src/tauri-config.test.ts src/update/app-update-service.test.ts src/console/app-update-settings.test.ts
npm run release:verify-feed -- --feed stable=https://qzq.zone/z-pet-updates/stable/latest.json --channel stable --current-version 0.2.3
npm test
npm run build
npm run docs:check
git diff --check
```

本任务不预期改动 Rust 逻辑，`app_update.rs` 只动注释；若实现中改到 updater 行为，补跑 `cargo test --lib --manifest-path src-tauri/Cargo.toml app_update`。多个 Agent 协调串行跑全量门禁。

## 非目标、风险与回滚

- 不改 updater endpoint、公钥、identifier 或 Tauri 权限；不为迁移发新版客户端。feed 位置不动：它已写入已分发客户端，且只有几 KB，留在主机上没有带宽问题。
- 首期不做 CDN，用 OSS 直连；流量增长后再评估。不接入 Gitee，不改 Gitea 配置，不动 qzq-web 及其自建对象存储，不瘦身安装包；这些如需推进另行立项。
- 删除 Gitea 发行仓之前，任何失败都可以把 feed 的 `url` 改回 Gitea 地址，资产仍在原处。删除之后的回滚手段是用已验证的离线归档重建发行仓并改回 feed，或在 OSS 恢复前引导用户从 GitHub 手动下载。
- 国内发行从此只有 OSS 一个资产源。缓解手段是 bucket 版本控制、离线归档、余额告警，以及 0166 的 GitHub 备用源；在本任务完成到 0166 启用之间，国内没有第二资产源。
- 清单与下载页索引跨系统，无法原子提交：索引先于清单发布，清单始终最后替换。索引已发布而 feed 未推进属于可恢复的部分完成状态，重跑时复用已校验索引与版本资产。索引更新依赖 OSS 条件写入 CAS，或有租约和过期恢复能力的锁对象，避免进程中断留下永久锁。
- 京东云的自定义域名与匿名访问规则、S3 兼容范围以实施时的官方文档与 A 步实测为准，不按其他云厂商的经验假设。
- 删除发行仓、创建 bucket、写入生产配置属人工执行的高风险动作，按仓库规则由维护者确认后进行；本任务文档不替代这些具体执行决定。

## 资料与收尾

2026-12-01 核对的官方资料：

- [京东云 OSS 的 S3 API 概述](https://docs.jdcloud.com/cn/object-storage-service/api/introduction-2)
- [自定义域名](https://docs.jdcloud.com/cn/object-storage-service/set-custom-domain-name-2)与[自定义域名 HTTPS 访问指引](https://docs.jdcloud.com/cn/object-storage-service/custom-domain-name-guidance)
- [OSS 价格总览](https://docs.jdcloud.com/cn/object-storage-service/price-overview)：外网下行 0.495 元/GB，CDN 回源下行 0.138 元/GB

完成后把实际验证的发布操作回填到 release checklist，把 feed 改写与旧客户端迁移边界回填到 update-test-channel。保留版本、源码 commit、产物哈希、bucket 与域名、发布阶段和验收范围的脱敏回执；凭据、原始安装包、私人路径和普通截图不入 Git。

A 与 B 完成并通过定向测试后移入 `verifying/`；C 的真实迁移、Gitea 删除与 D 的回填全部完成后才进入 `done/`。移动原文件并更新 `Updated`，运行 `npm run docs:index`。
