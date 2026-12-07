ID: ZP-2026-0190
Kind: ops
Priority: P1
Title: 发行资产迁到京东云 OSS 并下线 Gitea Release
Owner: qzq
Created: 2026-12-01
Updated: 2026-12-07
Scope: release-distribution, updater, release-tooling
Depends-On: -
Related: ZP-2026-0166, ZP-2026-0161, ZP-2026-0112, docs/ops/release-checklist.md, docs/ops/update-test-channel.md, docs/ops/public-source-migration-checklist.md

# 发行资产迁到京东云 OSS 并下线 Gitea Release

## 当前交接摘要（2026-12-07）

2026-12-01 维护者决定：正式安装包与 updater 包改由京东云 OSS 承载，国内的人工下载入口改为 qzq-web 中的下载页（由维护者另行实现，不在本仓库），Gitea 只保留代码托管，`QZQ/z-pet-releases` 下线。updater feed 仍留在 `qzq.zone` 静态目录，客户端不发版、不改 endpoint。

原资产托管的可用带宽有限。0.2.4 的 macOS `.app.tar.gz` 为 111.3 MB，`.dmg` 为 108.9 MB。多人并发下载时，单个连接的速度可能低于 `app_update.rs` 的 128 KiB/s 切源阈值。接入 GitHub 备用源后，这可能影响访问 GitHub 不稳定的用户。Gitee 已评估并排除，原因包括单附件 100M 上限、开源须人工审核及发行页防盗链验证码。[ZP-2026-0166](../deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md)

2026-12-04 开工，2026-12-05 完成线上切换。A、B 两步完成并通过定向测试（见「B 步实测回执」）。C 段的存量资产迁移、下载索引与 live feed 改写已在真实环境执行并逐项复核（见「C 步实测回执」）：v0.2.2–v0.2.4 的 15 个文件在 OSS 上，live stable feed 的包 URL 指向 OSS。D 段的仓库内文档已回填。

**任务已完成（2026-12-07）**：NAS 归档副本补齐、隔离仓重建演练与更新人工验收经维护者豁免、0.2.2 源码 commit 确认为 `69c57252`、`QZQ/z-pet-releases` 已删除、删除后匿名验证与 qzq-web 下载页验收通过、README 下载主入口改为下载页。回执见「C 段收尾回执（2026-12-07）」。

- **2026-12-07 维护者决定**：NAS 归档副本完成（`nas:/home/qzq/Work/z-pet/z-pet-releases-gitea-archive/`，从 m6 主检出的 `local/release/archive/` 经局域网 tar 流复制；`sha256sum -c SHA256SUMS` 19/19 通过，无 `._*` / `.DS_Store` 残留，701 MB）。同时豁免两项剩余验收：隔离仓归档重建演练（`npm run release:rebuild` 保留为删除后的回滚路径，不再作为删除前门禁）与双平台应用内更新「界面 + 重启」人工验收。理由：当前没有真实用户依赖 0.2.x 更新渠道，继续迭代优先；删除前的字节安全网由 OSS 公开副本、本机归档与 NAS 副本三份冗余承担。

- **方案修正**（控制台与官方文档核实，维护者确认）：京东云 OSS 没有 bucket 版本控制，「对象锁定」只能建空间时开启且会禁止覆盖 `index.json`，所以没开。自定义域名的 HTTPS 只能提工单（自助绑定仅 http，证书有效期需 ≥ 3 个月，生效 1–2 周），因此采用默认 Bucket 域名 `https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com`；以后换自定义域名走 C 段的同版本改写路径。
- `z-pet-releases` 桶已就绪（华北-北京 `cn-north-1`，公有读私有写）。发布身份可在此空间读、写、列举和中止分片，删除权限仅限 `_probe/` 与 `_verify/` 临时前缀。凭据由维护者在本机安全存储，余额告警已配置。
- **实测决定实现**：`ops/release/oss-probe.mjs` 24 项全过（见「A 步实测回执」）。条件写入由服务端原子裁决，因此资产用单次 `PutObject` 加 `If-None-Match: *`，索引用 `If-Match` CAS，不需要锁对象；单次 PUT 上限 5 GB，发行资产远小于此，不使用 multipart，中断不留半成品。
- **草稿区与正式区互斥**：下划线开头的对象前缀与 feed 目录是草稿区，发布凭据可以在那里删除。计划校验要求真实发行不得使用草稿区，演练计划（`"rehearsal": true`）只能使用草稿区，回执带 `rehearsal` 字段。
- **迁移清单**：`QZQ/z-pet-releases` 的 v0.2.2、v0.2.3、v0.2.4 共 15 个附件、700.1 MiB；live stable feed 公告 0.2.4；改写前两个包 URL 指向 Gitea，清单 SHA-256 为 `ff0e21f16e44cd2856faedbf8b667719a0cebabd8962f0b8b020107f7a3f6851`，改写后为 `421dff734f88f9f565d476e54973a93658191e46440bd284d63e17766eaf46f9`。匿名检索没有其他 z-pet 发行仓；0161 的一次性测试仓当时已删除。
- **待维护者**：无剩余事项（2026-12-07 全部办结）。
- **下一步**：无。任务已满足移入 `done/` 的条件。

## 目标

- 国内用户从下载页取得的安装包和已安装客户端通过 updater 获取的更新包，均由京东云 OSS 直接提供。
- 同一版本在 OSS 上的资产与现有发布字节、签名完全一致；feed 仍是公告的唯一入口，且始终最后发布。
- 下线 Gitea 发行仓后，live feed 中每个 URL 都可匿名获取，旧客户端的更新路径不中断。
- 发布工具以同一份 release plan 驱动 OSS 上传、匿名回读、清单替换与下载页索引生成，回执可追溯。

## 准备项

| 准备项 | 约束与完成时点 |
| --- | --- |
| Bucket 与域名 | 已完成（2026-12-04）：`z-pet-releases`，华北-北京，公有读私有写。没有绑定自定义子域名：京东云的自定义域名 HTTPS 只能工单托管证书，改用默认 Bucket 域名 `https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com`。qzq.zone 已过 ICP 备案（维护者 2026-12-01 确认） |
| 上传凭据 | 已配置仅供编程访问且限于发行空间的 IAM 身份。计划只记录环境变量名 `ZPET_OSS_ACCESS_KEY_ID` / `ZPET_OSS_SECRET_ACCESS_KEY`，密钥由维护者安全存储 |
| Bucket 防护 | 条件写入、受限删除权限和离线归档共同保证不可变性。2026-12-04 已配置余额告警。OSS 停服会同时影响国内下载与更新 |
| 离线归档位置 | 本机工作副本已完成（2026-12-05）：`local/release/archive/` 下 15 个资产、3 份 Release 元数据、改写前的 feed 原件、`manifest.json` 与 `SHA256SUMS`，`--verify-archive` 通过。放在主检出而不是 worktree，因为 worktree 删除时其 `local/` 会一起消失。NAS 副本已完成（2026-12-07）：`nas:/home/qzq/Work/z-pet/z-pet-releases-gitea-archive/`，从 m6 主检出经局域网 tar 流复制，NAS 侧 `sha256sum -c SHA256SUMS` 19/19 通过，无 `._*` / `.DS_Store` |
| 下载页入口 | qzq-web 下载页的正式 URL 由维护者提供，用于回填 README；页面由维护者在外部仓库实现，任务完成前需完成匿名读取索引与下载验收 |

## 当前事实与入口

2026-12-01 的核查结果，以及 2026-12-04 开工后的变化。

| 入口 | 当前状态 |
| --- | --- |
| [tauri.conf.json](../../../src-tauri/tauri.conf.json) | 正式 endpoint 只有 `https://qzq.zone/z-pet-updates/stable/latest.json`；地址已写入已分发的 0.2.4 客户端，不能迁移 |
| live stable feed | 公告 0.2.4。2026-12-05 起两个平台的包 URL 指向 `https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com/v0.2.4/<文件名>`，清单 SHA-256 `421dff73…46f9`；改写前为 `ff0e21f1…6851`（原件在归档的 `feed-before/latest.json`）。主机 `stable/` 目录里还留有历次随清单上传的 updater 包静态副本（0.2.2–0.2.4 的 `.app.tar.gz`、`.exe` 与 `.sig`），feed 从未指向它们，不在本任务删除范围 |
| Gitea 发行仓 | `QZQ/z-pet-releases`（Gitea 1.27.3）的 v0.2.2（5 个附件，208.6 MiB）、v0.2.3（5 个，205.2 MiB）、v0.2.4（5 个，286.2 MiB），合计 15 个附件 700.1 MiB。这个版本的 release 对象不带附件，要经 `/releases/<id>/assets` 取。2026-12-05 起资产已迁到 OSS，仓库仍在，待维护者确认后删除 |
| OSS | bucket `z-pet-releases`，endpoint `https://s3.cn-north-1.jdcloud-oss.com`，SigV4，virtual-hosted 风格。对象布局：`v<version>/<文件名>` 版本资产、`index.json` 下载页索引、下划线开头的草稿前缀（`_probe/` 探针专用，`_verify/` 演练用）。2026-12-05 起桶内 16 个对象：v0.2.2–v0.2.4 共 15 个资产与 `index.json` |
| [app_update.rs](../../../src-tauri/src/commands/app_update.rs) | `LOW_SPEED_WARMUP` 10 秒、`LOW_SPEED_WINDOW` 20 秒、`LOW_SPEED_THRESHOLD` 128 KiB/s；低于阈值时放弃当前下载并切到下一个 endpoint。代码不限制包 URL 的域名 |
| [release-plan.mjs](../../../ops/release/release-plan.mjs) | `SUPPORTED_PROVIDERS` 为 `gitea` 与 `oss`；`assetUrl` 是 release 文件公开地址的唯一推导规则；可选 `task` 字段写入回执；`rehearsal` 把演练计划限制在草稿前缀与草稿 feed 目录，真实发行计划不得使用草稿区 |
| [asset-source.mjs](../../../ops/release/asset-source.mjs) | 资产源接口：`authenticated`、`preflight`、`planVersion`、`ensureVersion`、`ensureAssets`、`publishDownloadIndex`。Gitea 实现在 [gitea-asset-source.mjs](../../../ops/release/gitea-asset-source.mjs)，OSS 实现在 [oss-release.mjs](../../../ops/release/oss-release.mjs) |
| [publish-release.mjs](../../../ops/release/publish-release.mjs) | provider 无关的编排，顺序固定为：本地资产 → 版本与资产 → 匿名回读每个资产 → 下载索引 → 原子替换静态 `latest.json` → 公网回读。阶段名带 provider 前缀；被阻断的运行同样落回执，`blocked` 记录来源、错误码与原因 |
| [download-index.mjs](../../../ops/release/download-index.mjs) | 下载页索引的合并规则与 CAS 发布 |
| [generate-updater-manifests.mjs](../../../ops/release/generate-updater-manifests.mjs) | 与发布计划共用 `release-plan.mjs` 的来源校验和 `assetUrl`；provider `oss` 的包 URL 为 `<assetBaseUrl>/v<version>/<文件名>` |
| [publish-update-channel.mjs](../../../ops/release/publish-update-channel.mjs) | 清单经 `static-ssh` 发布到 `qzq.zone`，带版本保护（公告版本必须严格高于 `--current-version`）；`buildRemoteRewriteScript` 是同版本改写的远端半边：与发布共用 `.publish.lock`，锁内核对旧清单哈希与版本后才原子替换 |
| [migrate-release-assets.mjs](../../../ops/release/migrate-release-assets.mjs) | 存量迁移（`npm run release:migrate`）：匿名读取公开 Gitea 发行仓，把每个版本当作产物目录按正式发布的同一套检查校验，之后才做条件写入、匿名回读与索引发布；同时写离线归档，`--verify-archive` 逐个核对摘要 |
| [rebuild-releases.mjs](../../../ops/release/rebuild-releases.mjs) | 归档重建（`npm run release:rebuild`）：按归档在指定 Gitea 仓重建 Release、tag、说明与附件并回读比对；是删除前的演练，也是删除后的回滚路径 |
| [rewrite-feed-urls.mjs](../../../ops/release/rewrite-feed-urls.mjs) | 同版本 feed 改写的本地半边：要求 `--expect-manifest-sha256`，逐平台证明新地址的包与现网逐字节一致且验签通过，清单除 `url` 外不得有任何差异；拒绝、回读不符都落回执 |
| [oss-probe.mjs](../../../ops/release/oss-probe.mjs) | S3 兼容性探针，写入限定在 `_probe/<run-id>/` 并在结束时清理 |
| 依赖 | `@aws-sdk/client-s3` 3.1184.0，精确锁定的 devDependency；校验和模式用 `WHEN_REQUIRED` |

### A 步实测回执（2026-12-04）

`node ops/release/oss-probe.mjs --bucket z-pet-releases --region cn-north-1`，24 项全部通过；报告在被忽略的 `local/release/oss-probe/`。

| 能力 | 观察到的结果 |
| --- | --- |
| SigV4 与策略边界 | HeadBucket、ListObjects 均 200，访问另一受限桶返回 403，删除探针范围外的对象返回 403 |
| `Cache-Control` 长度 | 最长 30 字节，31 字节即 `400 InvalidArgument: Cache-Control too long`。版本资产用 `max-age=31536000, immutable`（28 字节），索引用 `no-cache` |
| 匿名读取 | 默认 Bucket 域名上匿名 GET / HEAD 返回 200，`Content-Type`、`Content-Disposition`、`Cache-Control`、ETag 原样返回；`Range` 的 `bytes=100-199`、`bytes=0-0`、`bytes=-10` 都返回 206 且切片一致；不存在的对象返回 404 |
| 索引重验证 | `no-cache` 保留，JSON 不被强制为附件；带 `If-None-Match` 的请求返回 304 |
| 文件类型 | `.json`、`.sig`、`.exe`、`.dmg`、`.app.tar.gz` 都能在默认域名匿名下载并保留各自的 `Content-Type` |
| 条件创建 | `PutObject` 带 `If-None-Match: *`：首次 200，第二次 412 `PreconditionFailed`，对象不变 |
| CAS | `If-Match` 为错误 ETag 时 412 且对象不变，为当前 ETag 时 200 |
| 并发 | 8 路并发条件创建恰好 1 个成功、7 个 412；8 路并发 CAS 同样恰好 1 个成功 |
| 无效的替代手段 | `x-jss-forbid-overwrite`、`x-oss-forbid-overwrite` 被忽略（200 且被覆盖）；`CopySourceIfMatch` 被忽略（与文档一致） |
| 111 MiB 单次 PUT | 116,391,936 字节，上传 28.9 秒（32.2 Mbps）；匿名整包下载 16.1 秒（约 7.2 MB/s），首字节 187 ms，SHA-256 一致，中段 1 MiB 的 Range 返回 206 且一致；再次条件创建返回 412 |
| multipart | 未完成的分片可列出、中止后消失；分片 ETag（带 `-N`）能被 `If-Match` 接受。本任务不使用 multipart，仅作记录 |
| SDK 默认校验和模式 | `WHEN_SUPPORTED` 上传后字节一致；发布客户端仍用 `WHEN_REQUIRED` |
| CORS | 未配置：带 `Origin` 的 GET 无 `Access-Control-Allow-Origin`，预检 403。下载页跨域读取索引前需配置 bucket CORS，或由 qzq-web 服务端读取 |

另有两项操作中遇到的平台事实：批量删除 `DeleteObjects` 必须带 `Content-MD5`，否则 400 `MissingContentMD5`，逐个 `DeleteObject` 不需要；子用户名最长 20 个字符，别名不允许空格。

### B 步实测回执（2026-12-04）

在真实 bucket 的草稿前缀 `_verify/` 和独立的草稿 feed 目录中执行，计划为 `rehearsal: true`、版本 0.2.4。回执与日志在被忽略的 `local/release/`。

| 场景 | 观察到的结果 |
| --- | --- |
| dry-run | 不发任何签名请求；执行后桶内 0 个对象，隔离 feed 返回 404 |
| 同名异内容 | 预置 24 字节的 `_verify/v0.2.4/z-pet_0.2.4_aarch64.dmg` 后 `--apply` 被阻断：`release publish blocked (oss-asset-conflict): … already exists with 24 bytes, expected 114142268; a correction needs a new version`。其余资产一个都没有上传，两份 feed 未变；失败回执的 `blocked` 记录来源 `oss-verify`、错误码 `oss-asset-conflict` 与原因 |
| `--apply` | 3 分 17 秒完成。阶段依次为 `local-inventory: verified`、`oss-release: verified`、`oss-assets: uploaded`、`anonymous-assets: verified`、`download-index: created`、`feed-published: published`、`anonymous-feed: verified`，`complete: true`；隔离 feed 清单 SHA-256 `8f864f06fcbd2a4cd2731dd91335dedd81e1bcebeac3014d01fabc5f29743595` |
| 幂等重跑 | `oss-assets: reused`、`download-index: unchanged`、`feed-published: already-announced`、`anonymous-feed: verified`；没有对象写入，没有清单替换 |
| 公网独立核对（curl，无 cookie） | `_verify/index.json` 200、`application/json`、`cache-control: no-cache`；`.app.tar.gz` 的 HEAD 200、`application/gzip`、116,718,975 字节、`content-disposition: attachment; filename=…`、`cache-control: max-age=31536000, immutable`、`accept-ranges: bytes`；`Range: bytes=1000-1999` 返回 206 且 `content-range` 一致 |
| live feed | 全程保持 `ff0e21f1…f6851` |

演练结束后删除了 `_verify/` 前缀与隔离 feed 目录，桶内对象数恢复为 0，已有 feed 目录保持原状。

## 分步交付

### A. 准备与基线

- [x] 维护者完成上表中的 bucket、子域名与证书、AccessKey、版本控制与告警。
- [x] 在隔离前缀实测京东云 OSS 的 S3 兼容接口：SigV4 签名、上传 111 MB 级对象、`Content-Type` 与 `Content-Disposition`、自定义域名下的匿名 `GET` / `HEAD`、`Range` 请求返回 206，以及资产条件创建和索引 `If-Match` / ETag CAS 是否可用。不假设 bucket 默认域名可匿名访问。
- [x] 盘点 Gitea 上全部 z-pet 发行仓、Release、资产清单与 live feed 当前指向，落成迁移清单。

**验收**：无 cookie、无签名的请求能在默认 Bucket 域名匿名取回测试对象且响应头正确（自定义域名改为工单托管后另行验收）；Range 请求返回 206；凭据只存在于钥匙串与进程环境变量。

### B. 发布工具增加 OSS 资产源

- [x] `release-plan.mjs` 的 `SUPPORTED_PROVIDERS` 增加 `oss`，新增对应配置块（endpoint、bucket、region、prefix、`assetBaseUrl`、凭据环境变量名）。`gitea` 保持为合法 provider 以支持回滚；未启用的源不要求配置或网络。
- [x] 从 `publish-release.mjs` 抽出资产源接口（规划版本、确保资产、匿名回读、生成资产 URL），新增 OSS 实现。默认用 devDependency 形式的 S3 SDK，不进入运行时依赖；凭据只经环境变量读取。
- [x] 固定 URL 与对象键映射：`assetBaseUrl` 是自定义域名下与 OSS `prefix` 对应的公开根目录，版本资产对象键为 `<prefix>/<tag>/<文件名>`，对外 URL 为 `<assetBaseUrl>/<tag>/<文件名>`。stable tag 固定为 `v<version>`，并与发布计划及源码 tag 校验一致；所有生成器和发布器调用同一 URL 生成逻辑。
- [x] 版本化对象按不可变资产处理。上传使用 OSS 已验证的条件创建或等效原子互斥机制，确保并发计划不能在检查后覆盖同名对象。同名同字节可复用，同名异内容必须失败。明确 multipart 中断后的清理与重试行为。`.json` / `.sig` 按文本类型提供，安装包与 updater 包按二进制类型提供并带 `attachment` 的 `Content-Disposition`；版本化对象设为不可变缓存。清单与索引不写入任何签名 URL 或 token。
- [x] OSS stable 发布顺序固定为：上传 → 匿名回读每个资产并比对 SHA-256 与 updater 签名 → 合并并发布下载页索引 → 原子替换静态 `latest.json` → 公网回读 feed 并按 feed URL 重新下载校验。索引与 feed 都指向已验证资产，feed 始终最后推进。阶段名不再写死 Gitea，回执记录实际 provider。任务归属从计划提供，迁移回执标记 `ZP-2026-0190`；通用发布器不得把所有操作硬编码归入历史任务 `ZP-2026-0161`。
- [x] 让 `generate-updater-manifests.mjs` 的 `static` provider 与 OSS 资产源使用同一套来源定义，避免两套校验。
- [x] 测试用假 S3 客户端覆盖：复用、异内容拒绝、并发同名写入、匿名回读不一致时阻断公告、中断续跑与未完成 multipart 处理、dry-run 无外部写入、OSS 未启用时计划仍合法。

**验收**：dry-run 不产生外部写入；`--apply` 在隔离 bucket 或前缀上完整走通；任一资产回读不一致时 live feed 保持原样。2026-12-04 在 `_verify/` 前缀与隔离 feed 目录上全部通过，见「B 步实测回执」；匿名回读不一致时阻断公告由假 S3 与假 reader 的定向测试覆盖（170 个用例）。

### C. 存量迁移与下线 Gitea Release

进度（2026-12-07）：全部 7 项完成或经维护者豁免，见「C 段收尾回执（2026-12-07）」。

- [x] 把 v0.2.2–v0.2.4 的全部资产按原文件名上传到 OSS，逐个与 Gitea 匿名下载的原始字节比对 SHA-256，updater 包用公钥复验签。
- [x] 同一批资产完成离线归档并校验通过。归档包含每个资产原始字节与 SHA-256、tag、Release 说明及可重建所需元数据、删除前的 live feed 原件。2026-12-05 本机归档 `--verify-archive` 通过；2026-12-07 NAS 副本完成并整份校验（见「当前交接摘要」）。删除仓库前的隔离仓重建演练经维护者 2026-12-07 决定豁免：安全网由 OSS 公开副本、本机归档与 NAS 副本三份冗余承担，`npm run release:rebuild` 保留为删除后的回滚路径。
- [x] 先生成并发布包含 v0.2.2–v0.2.4 OSS 资产的索引，再改写 live stable feed 的包 URL 为 OSS 地址。Feed 的版本、签名、`pub_date`、说明均不变，只换 `url`。新增显式“同版本改写”路径，必须要求操作者提供预期旧 manifest SHA-256，并在远端锁内重新读取并核对当前版本与旧 manifest 哈希；解析比较新旧清单，除各平台 `url` 外字段必须完全相同。校验通过后在同一锁内原子替换，记录旧新哈希、URL 摘要和结果。并发修改或基线不符时拒绝写入并留失败回执，不绕过现有发布锁。
- [x] 用 `npm run release:verify-feed` 以 `--current-version 0.2.3` 核对改写后的清单。
- [x] 真实应用内更新：安装 v0.2.3 后走“检查 → 下载（来自 OSS）→ 验签 → 安装 → 重启”。2026-12-06 已复验双平台正式资产的下载与验签，macOS 另经原生更新插件完成原位替换（见「12-06 更新复验」）；剩余的界面操作与重启人工验收经维护者 2026-12-07 决定豁免，理由是当前没有真实用户依赖 0.2.x 渠道。
- [x] 维护者确认后删除 `QZQ/z-pet-releases`。0161 的一次性测试仓此前已删除，删除前经登录态仓库检索确认 Gitea 实例上不再有其他 z-pet 发行仓。2026-12-07 维护者明确授权后由 Agent 经 Gitea web 界面（qzq.zone/gitea，1.27.3）执行删除，弹窗按仓库名确认；删除前复核三份离线副本可读（m6 与 NAS 归档当日 `SHA256SUMS` 校验 19/19，OSS 15 个资产、下载索引与 live feed 包 URL 匿名 HEAD 全部 200）。
- [x] 删除后以全新匿名会话验证 feed 中每个 URL 可下载，旧 Gitea 地址返回 404 属预期。回执见「C 段收尾回执（2026-12-07）」。

**验收**：feed 与全部资产可匿名获取并验签通过；Gitea 上不再有 z-pet 发行仓；离线归档可重建 Release；README 与下载入口不再指向 Gitea。

#### C 步实测回执（2026-12-05）

先在草稿前缀 `_verify/` 上把迁移工具完整演练了一遍：dry-run 从 Gitea 匿名取回 15 个文件并校验，`--apply` 写入草稿区、匿名回读并发布草稿索引，核对后删除。之后执行正式迁移与 feed 改写。回执在被忽略的 `local/release/receipts/`，本机归档在 `local/release/archive/`。

| 步骤 | 观察到的结果 |
| --- | --- |
| 存量迁移 dry-run | feed 覆盖检查通过：live feed 手头的两个包都在迁移清单里。三个版本各 5 个文件按正式发布的同一套检查校验通过：包内身份、updater 验签（key id `c8e60a3a127e4ada`）、DMG 载荷与签名包的可执行文件一致。每个版本只有两条已知告警（`.sig` 未记录版本）。桶内写入了 0 字节 |
| 存量迁移 `--apply` | 2 分 19 秒完成。每个版本依次 `oss-assets: uploaded`、`anonymous-assets: verified`、`download-index: created / added / added`，`complete: true`。桶内正好 16 个对象（15 个资产加 `index.json`），共 734,082,472 字节 |
| 独立核对（curl，不经发布工具） | 15 个对象的 HEAD：长度与归档一致，`Content-Type`、`Cache-Control: max-age=31536000, immutable`、`attachment` 文件名正确。整包下载 0.2.4 的 `.exe` 以及 0.2.3、0.2.2 的 `.app.tar.gz`：SHA-256 与归档一致，签名用随包公钥验证有效。本机实测 OSS 下载 6–53 MiB/s；同一时段从 Gitea 主机取回只有约 0.45 MB/s |
| 第三份比对 | 归档中 12 个 updater 包与签名文件的 SHA-256 均与 stable 历次发布的静态副本相同 |
| 归档自检 | `--verify-archive`：19 个文件（15 个资产、3 份 Release 元数据、改写前的 feed 原件）complete and intact |
| feed 改写 dry-run | live 清单哈希等于归档里的改写前原件；暂存清单与现网只差两行 `url`；Gitea 与 OSS 上的两个 0.2.4 包逐字节一致并验签通过 |
| feed 改写 `--apply` | `live-baseline: verified`、`package-equality: verified`、`feed-rewritten: rewritten`、`anonymous-feed: verified`。清单 SHA-256 由 `ff0e21f1…6851` 变为 `421dff73…46f9`，除两个 `url` 外逐字段相同；主机目录没有残留的暂存文件 |
| 幂等重跑 | 按新哈希重新准备，本地判定 `already-rewritten`，没有主机调用 |
| `verify-feed` | `--current-version 0.2.3` 核对改写后的清单，输出 `feed verified (stable=0.2.4, update-available)` |

演练中修掉的两处：发布器被阻断时原本不落回执，现在和改写工具一样写 `blocked`；演练的 `--apply` 曾把共享归档标成已完成，现在只有非演练的完整运行才能置为完成，演练也不会改写真实迁移留下的归档清单。

迁移后的文件（OSS 上的 `v<version>/<文件名>`，与 Gitea 原文件逐字节一致）：

| 版本 | 文件 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| v0.2.4 | z-pet_0.2.4_aarch64.dmg | 114142268 | `8bcf3a7258e1c50ce675b5338792fe2e35b421eb4015578f71a2edd4d49f42dd` |
| v0.2.4 | z-pet_0.2.4_aarch64.app.tar.gz | 116718975 | `24848d931044d8211f96754bfffe55d7625c5120fe8c68cc6161a2a0b72d05a1` |
| v0.2.4 | z-pet_0.2.4_aarch64.app.tar.gz.sig | 404 | `4a68e6e3cbb885ced8a7d26f6427d97372e2ea1ad5b993c847c10ab5f34eb50d` |
| v0.2.4 | z-pet_0.2.4_x64-setup.exe | 69290862 | `597a2d116e4f9949f16518ebf0f5131dce52058cd46c9646e13ecfb37527ecc2` |
| v0.2.4 | z-pet_0.2.4_x64-setup.exe.sig | 416 | `ec43d4cb094514fea843f34b5146d7ba98ad65c9018979d2fdc5eedaf387de64` |
| v0.2.3 | z-pet_0.2.3_aarch64.dmg | 73035628 | `c3c63e6df7dc564c78c61ef4123a1ea8eec986221913096e2d27923e882f5748` |
| v0.2.3 | z-pet_0.2.3_aarch64.app.tar.gz | 72899128 | `3bf38572f602d427154ad238b85eb673cc54766f41d76e93955c89056a782b3a` |
| v0.2.3 | z-pet_0.2.3_aarch64.app.tar.gz.sig | 420 | `fa83689ddf11023d5bfda00f010d44b3395b898122f31bae41cf4c4aceac3a9f` |
| v0.2.3 | z-pet_0.2.3_x64-setup.exe | 69274693 | `b99fd3667cd8aa3aa33e782f84a73a8a43700f75a41b0047e11bf0dd03391bb4` |
| v0.2.3 | z-pet_0.2.3_x64-setup.exe.sig | 416 | `e6d30d0d08545c20f9141792ea645c1edb8c22c4c1eaac3306479503407bdc12` |
| v0.2.2 | z-pet_0.2.2_aarch64.dmg | 74036594 | `a3ad633a5a43e2b14a1177ea40c73826b439fbe663b29e8473bc22e96deb0999` |
| v0.2.2 | z-pet_0.2.2_aarch64.app.tar.gz | 75388553 | `e80edacfe63f4b593eb00ac30380f374d568548abe588115488650dc6a73df95` |
| v0.2.2 | z-pet_0.2.2_aarch64.app.tar.gz.sig | 420 | `d8c987b510a92d1037b1377045b0734b9528e70a4362519a30c5cee5dc4c81f6` |
| v0.2.2 | z-pet_0.2.2_x64-setup.exe | 69286705 | `57ebf413a45d440c725930bdf8c4f75e03dfbab8e038c87fdcdf3445cb0d0b48` |
| v0.2.2 | z-pet_0.2.2_x64-setup.exe.sig | 416 | `0aa4d2f762a46267c2ab8fc20112fdb1a7299cd19ef3c6ca957b8b774b3d698a` |

#### 12-06 更新复验

- 正式清单仍公告 0.2.4，发行源码为 `f260d50e`，两个包均指向 OSS。以 0.2.3 检查可发现更新，以 0.2.4 检查返回已是最新版。复验基线 `dev`（`8ee98598`）仍使用 0.2.4，后续提交尚无对应的正式更新包。该基线的更新相关 Vitest 148 项及 Rust 28 项全部通过。
- macOS arm64 用 Tauri 2.12.2 和 updater 插件 2.13.2，在临时测试程序中加载正式配置，以 0.2.3 检查清单。插件从 OSS 读完并验签 116,718,975 字节，把正式 0.2.3 的隔离应用副本原位替换成 0.2.4。更新后可执行文件哈希与签名包一致，`codesign --verify --deep --strict` 和 `--check-pi-runtime` 通过。
- Windows x64 验收从清单指定地址完整下载 69,290,862 字节。内嵌产品版本为 0.2.4，SHA-256 与上表一致。用正式 0.2.3 可执行文件内置的公钥验证了清单签名和签名注释。
- 本轮仍待验证正式客户端内的界面操作、自动重启和用户数据连续性，以及 Windows 执行 NSIS 安装。
- 2026-12-07：维护者决定豁免上述剩余人工验收（界面操作、自动重启、用户数据连续性、Windows NSIS 执行安装）。覆盖范围以上方 12-06 复验为准；理由与记录见「当前交接摘要」的 2026-12-07 决定。

#### C 段收尾回执（2026-12-07）

| 事项 | 回执 |
| --- | --- |
| 0.2.2 源码 commit 确认 | `69c57252e27408d501b0ce9e8b13bb8492fb4217`（`chore: prepare 0.2.2 release`）由推断升级为确认，三重证据：①该提交正是 0.2.1 → 0.2.2 的版本号提交（`package.json`、`tauri.conf.json`、`Cargo.toml` 五处 `version` 字段，2026-11-22 09:52:24 +08:00）；②版本号提交（09:52:24）到 Release 发布（10:17:39 +08:00）之间所有分支零提交；③迁移时已核验 15 个产物包内产品版本为 0.2.2。三者合起来意味着产物只可能出自该提交。OSS 索引登记值一致，归档与索引中的 `inferred` 标记保留作推导过程记录，不再改写已发布对象 |
| 删除前复核 | m6 与 NAS 归档当日各自 `SHA256SUMS` 校验 19/19；OSS 上 15 个资产、`index.json`、live feed（已公告 0.3.0）两个包 URL 匿名 HEAD 全部 200；Gitea 登录态检索 `q=z-pet` 只剩 `QZQ/z-pet-releases` 一个发行仓 |
| 删除执行 | 2026-12-07 维护者明确授权后，Agent 经 Gitea web 界面登录 QZQ 账号执行：仓库设置 → 危险操作区 → 删除本仓库，弹窗按仓库名确认。页面返回「仓库已删除。」，仓库计数 25 → 24 |
| 删除后匿名验证 | 仓库页、`releases/tag/v0.2.2`、附件下载 URL、`.rss` 全部 404；live stable feed（0.3.0）两个包 URL 200；OSS `v0.2.4` DMG 与 `index.json` 200。旧客户端更新路径不受影响（endpoint 在 qzq.zone，包在 OSS） |
| qzq-web 下载页验收 | `https://pet.qzq.zone/download` 匿名 200；渲染后显示「当前版本 0.3.0」，macOS / Windows 下载按钮指向 `z-pet-releases.s3.cn-north-1.jdcloud-oss.com` 的 v0.3.0 资产，页面运行时读取 OSS `index.json`，含「全部历史版本」入口；页面无任何 Gitea 引用 |
| README 回填 | 下载地址一节主入口改为 `https://pet.qzq.zone/download`（含全部历史版本说明），保留 v0.3.0 双平台 OSS 直链；README 无 Gitea 引用 |
- 同日修复安装暂缓后的重试。用隔离更新状态在 `http://127.0.0.1:1420/?view=console&section=advanced` 验证一次检查、一次下载、两次安装调用，以及重新打开后恢复「重试安装」。DPR 2 下检查 `1100×760`、`820×620`、`560×420`，主滚动区 `clientWidth/scrollWidth` 分别为 `880/880`、`600/600`、`343/343`，按钮完整可见且可用 Enter 操作。

#### C 段改写路径演练回执（2026-12-04）

改写分两半：本地 `rewrite-feed-urls.mjs` 证明每个包在新地址上与现网逐字节一致并验签，远端 `buildRemoteRewriteScript` 在与发布相同的 `.publish.lock` 内核对旧清单哈希与版本后才原子替换。演练只触碰隔离 feed 目录与一次性沙箱，stable feed 全程为 `ff0e21f1…f6851`。

| 场景 | 观察到的结果 |
| --- | --- |
| 隔离 feed dry-run | 把 stable 清单的原样字节放进 `_verify/latest.json`。清单能按 feed 的序列化原样往返，所以暂存清单与现网只差两行 `url`。Gitea 的 v0.2.4 两个包与 OSS 同名对象逐字节一致，并通过 updater 公钥验签（key id `c8e60a3a127e4ada`）：`z-pet_0.2.4_aarch64.app.tar.gz` 116,718,975 字节，SHA-256 `24848d931044d8211f96754bfffe55d7625c5120fe8c68cc6161a2a0b72d05a1`；`z-pet_0.2.4_x64-setup.exe` 69,290,862 字节，SHA-256 `597a2d116e4f9949f16518ebf0f5131dce52058cd46c9646e13ecfb37527ecc2` |
| 隔离 feed `--apply` | `live-baseline: verified`、`package-equality: verified`、`feed-rewritten: rewritten`、`anonymous-feed: verified`；清单由 `ff0e21f1…f6851` 变为 `2b3050e72781934d10131c9430089047f490849c2a86cdba9e2f8cc8627969cb`，公网回读一致，主机无残留暂存目录 |
| 幂等重跑 | 按改写后的哈希重新准备，本地判定 `already-rewritten`，没有主机调用 |
| 主机沙箱 7 项 | 一次性目录 `_rewrite-sandbox/` 内：正常改写、已改写识别、非基线拒绝、版本不符拒绝、无 live 清单拒绝、暂存清单摘要不符拒绝，以及排在持锁发布之后醒来并拒绝被替换的 feed，全部通过；每次拒绝后 live 清单原样保留、无残留；沙箱已删除 |

### D. 下载入口与文档回填

前两项（索引契约与发布顺序）已随 B 段实现，由 `download-index.mjs` 与编排的定向测试覆盖；其余是文档与外部页面的回填。

- [x] 固定索引地址为 `<assetBaseUrl>/index.json`，它是唯一的可变索引对象，使用短缓存或要求重新验证。索引按版本降序列出 `version`、`pubDate`、`notes`、`sourceCommit` 与 `assets`（`platform`、`kind` 取 installer / updater、`name`、`url`、`size`、`sha256`）。Windows `.exe` 同时承担 installer 与 updater，在下载页索引中只列一次，`kind` 为 installer。版本 URL 按 B 节规则生成。发布器通过 OSS 已实测可用的 `If-Match` / ETag CAS 更新索引，并记录读取时的基线 ETag；如需采用锁对象，必须具备唯一 owner token、租约期限和过期锁恢复机制，进程中断后不能永久阻塞发布。保留历史版本、按版本去重，并对同版本仅接受相同资产哈希的幂等重跑；发现不同哈希或并发基线变化时拒绝覆盖并留回执。
- [x] 索引只在该版本所有 OSS 资产完成匿名回读后发布，且先于 stable feed。索引发布失败时不推进 feed。索引成功而 feed 发布失败时保留指向已验证资产的索引，记录部分完成状态并支持从该阶段幂等续跑。
- [x] qzq-web 下载页只读索引，不手填版本与链接。2026-12-07 匿名端到端验收通过：页面渲染显示当前版本 0.3.0，下载按钮指向 OSS 资产并运行时读取 `index.json`，见「C 段收尾回执（2026-12-07）」。正式 URL：`https://pet.qzq.zone/download`。
- [x] README 下载地址改为 qzq-web 下载页（主入口），保留 v0.3.0 双平台 OSS 直链；GitHub 入口只要求接入 0166 的人工下载阶段 A，不等待 0166 的后续发布自动化与应用内双源阶段。
- [x] 回填 [release checklist](../../ops/release-checklist.md)：发行流程、“清单里的包 URL 指向 Gitea”等表述、首期 endpoint 说明与旧客户端迁移边界。
- [x] 回填 [update-test-channel](../../ops/update-test-channel.md)：Gitea 承载版本资产的表述与 `--asset-base-url` 说明。
- [x] 回填 [迁移检查表](../../ops/public-source-migration-checklist.md)：目标结构中保留 `z-pet-releases` 的条款，以及阶段 9 的发行目标与“Gitea 优先”验收。
- [x] 更新 [ZP-2026-0166](../deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md)：自有源的定义、阶段 B 的 provider 范围、阶段 C 的验收表述。
- [x] 更新 `docs/AGENT_NAV.md`、`app_update.rs` 顶部注释、`ops/release/plans` 示例与 fixtures 命名、`package.json` 脚本名（如有变化）。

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
- live feed 现在指向 OSS。删除 Gitea 发行仓之前，任何失败都可以把 feed 的两个 `url` 改回 Gitea 地址，资产仍在原处；改写前的清单原件在归档的 `feed-before/latest.json`。删除之后的回滚手段是用离线归档重建发行仓并改回 feed，或在 OSS 恢复前引导用户从 GitHub 手动下载。
- 国内发行以 OSS 为唯一的完整资产源。风险缓解措施包括条件写入、离线归档、余额告警和计划中的 GitHub 备用源。0.2.2–0.2.4 的 updater 包与签名另有一份逐字节相同的静态应急副本，`https://qzq.zone/z-pet-updates/stable/<文件名>` 可匿名访问。OSS 不可用时可以将 feed 改回这些地址，下载容量有限。DMG 的备份依赖离线归档。[ZP-2026-0166](../deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md)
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
