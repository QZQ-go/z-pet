# 开源发行 Release Checklist

> 维护人：qzq
> 最后更新：2027-01-03（ZP-2027-0006 增加主动检查与逐版本提醒验收）
> 上次更新：2026-12-18（macOS 最低系统版本核验）
> 上次更新：2026-12-09（ZP-2026-0200：Windows 安装与更新的 VC++ 运行库条款验收）
> 上次更新：2026-12-06（ZP-2026-0195.7：新增宿主聊天 WebView 验收硬门禁；跨版本升级与回退的数据边界）
> 上次更新：2026-12-05（ZP-2026-0190：发行资产迁到京东云 OSS；发布计划新增 oss provider、下载页索引、存量迁移、归档重建与同版本 feed 改写）
> 上次更新：2026-11-26（新增版本、分支与 tag 约定：不设 release 分支，发布以 main 上的 vX.Y.Z tag 标记）
> 上次更新：2026-11-23（ZP-2026-0161 首发验收归档）
> 上次更新：2026-11-02（ZP-2026-0161：首发采用单一自有 stable endpoint 与公开 Gitea 版本资产，新增发布计划、资产 inventory 和 Gitea 发布适配）
> 上次更新：2026-10-30（更新源改为 GitHub Release + qzq.zone 静态目录；新增受控测试通道，见 [update-test-channel.md](./update-test-channel.md)）
> 上次更新：2026-10-26（ZP-2026-0093 已验收：Pi 随包运行时 + 16 动作完整门禁，macOS arm64 / Windows x64 双平台通过；Linux 与安装器链路为不覆盖项）
> 适用范围：任何面向公开渠道的 z-pet 发行（tag、安装包、Release 发布）

> Gitea 单源首发已通过真实发布与桌面验收。双平台正式包升级、Windows 正式包错误与重试验收、公开回读和发行回执见 [ZP-2026-0161](../tasks/done/ZP-2026-0161-gitea-first-release-distribution.md)。发行资产自 2026-12-05 起在京东云 OSS，Gitea 发行仓已于 2026-12-07 删除（迁移、归档与同版本 feed 改写的回执见 [ZP-2026-0190](../tasks/done/ZP-2026-0190-oss-release-assets-and-gitea-release-retirement.md)）。GitHub 镜像与双源接入已搁置（[ZP-2026-0166](../tasks/deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md)，重启触发条件见该任务）；当前发行单源 OSS 即为最终形态。

源码首次公开及 GitHub 代码托管迁移按[源码公开与托管迁移检查表](./public-source-migration-checklist.md)依次验收。通过源码公开门禁不代表安装包双源发行或客户端更新迁移已完成。

## 桌面 updater 发行门禁（ZP-2026-0161）

正式 Release 由维护者手工触发。提交、合并和 tag 不会上传正式资产或推进更新清单。发布计划记录版本、源码 commit、应用 identifier、资产目录、当前已公告版本、启用的来源与静态 feed 目标。按[发布计划样板](../../ops/release/plans/oss-release.example.json)创建 `local/release/plans/` 下的 JSON（provider `oss`；[gitea-first-release.example.json](../../ops/release/plans/gitea-first-release.example.json) 是回滚到 Gitea 发行仓时的样板）。计划中的凭据字段填写环境变量名，发布进程从环境读取对应的值。

```bash
# 1) dry run：校验资产、生成清单，不上传、不改公告
node ops/release/publish-release.mjs --plan local/release/plans/release.json

# 2) 只读匿名预检：tag 现状、已公开资产与下载索引能否匿名读取
node ops/release/publish-release.mjs --plan local/release/plans/release.json --check-anonymous

# 3) 执行发布（需要计划指定的凭据：OSS 来源是访问密钥对，Gitea 来源是 token；stable 需要计划里的 currentVersion）
# 先在受控发布环境设置并导出计划指定的凭据变量
node ops/release/publish-release.mjs --plan local/release/plans/release.json --apply
```

发布顺序固定，脚本逐步推进并在每步留回执：本地资产 → 版本与资产（OSS 是条件写入 `v<version>/` 下的对象，Gitea 是 draft 与附件）→ 匿名下载每个资产 → 下载页索引 → 原子替换静态 `latest.json` → 公网回读清单并按其中的两个平台 URL 重新下载校验。任一步失败都不会把公告指向尚未就绪的资产；被阻断的运行同样落回执，`blocked` 记录来源、错误码与原因。

- 资产 inventory 要求：macOS 必须有首次安装 `.dmg`、updater `.app.tar.gz` 与 `.sig`；Windows 必须有 NSIS `.exe` 与 `.sig`（同一个 `.exe` 同时承担首次安装和更新）。stable 强制双平台，`--allow-partial-platforms` 只对 test 通道有效，stable 也拒绝 prerelease 版本。
- 身份校验读的是二进制本身，不是文件名：macOS 取 `.app.tar.gz` 内 `Contents/Info.plist` 的 `CFBundleShortVersionString` / `CFBundleIdentifier` 与主可执行文件的 Mach-O cputype；Windows 取 NSIS 里的版本字符串表；有 `hdiutil` 时还会挂载 `.dmg` 比对同一可执行文件的 SHA-256。
- 签名校验是密码学校验：`ops/release/minisign.mjs` 用 `plugins.updater.pubkey` 对每个 updater 包做 Ed25519 验签（`ED` = BLAKE2b-512 预哈希），与客户端安装前的判断一致。哈希清单只做一致性核对，不能替代验签。
- 同名资产先比哈希：内容一致才复用，内容不同立即停止；已公开版本不会被打回 draft 或覆盖，纠错发行用新版本。上传中断、重复执行、公开后回读失败都能通过重跑同一计划从已确认的阶段继续。
- 公网回读不是"清单返回 200 就算成功"：脚本会下载两个平台的实际文件、核对 SHA-256 与签名；登录页 200、重定向到短期签名 URL、截断传输都会失败。

发布前先跑一次静态 fixture 自检，确认校验器本身可用：

```bash
npm run release:verify-feed:fixture
```

发布后可以单独复核已公开的清单（目录或 HTTPS URL 都接受，单源合法，多源则要求版本、签名和资源名一致）：

```bash
npm run release:verify-feed -- --feed stable=https://qzq.zone/z-pet-updates/stable/latest.json --channel stable --current-version <installed-version>
```

校验器只检查清单契约（平台范围、HTTPS、非 MSI、资源名含版本、签名结构、版本方向）。包级哈希与密码学验签由 `publish-release.mjs` 和客户端下载路径负责。

### 更新源配置与测试包

- 客户端更新源以 `src-tauri/tauri.conf.json` 的 `plugins.updater.endpoints` 为唯一事实来源，首期只有一个：`https://qzq.zone/z-pet-updates/stable/latest.json`（qzq.zone 静态目录）。清单里的包 URL 指向 OSS bucket `z-pet-releases` 的 `v<version>/<文件名>`。`src-tauri/src/commands/app_update.rs` 只保留同值的 `DEFAULT_UPDATE_ENDPOINTS` 兜底，配置缺失或为空时才生效，并由 `updater_endpoints_come_from_the_shipped_config_with_a_documented_fallback` 断言与配置一致。
- 首期刻意不预置 GitHub endpoint：没有清单的 URL 只会增加失败等待。后续接入 GitHub 时，必须先由本自有 feed 发布一个带新 endpoint 列表的客户端，再验证双源切换；旧客户端不会因为服务器新增 GitHub 而自动知道第二源。
- 正式版本资产是 OSS bucket `z-pet-releases`（华北-北京 `cn-north-1`，公有读私有写）里的不可变对象：键为 `v<version>/<文件名>`，公开地址由 `ops/release/release-plan.mjs` 的 `assetUrl` 从 `<assetBaseUrl>/v<version>/<文件名>` 推导，当前 `assetBaseUrl` 是默认 Bucket 域名 `https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com`。上传用 `PutObject` 加 `If-None-Match: *` 的原子条件创建：同名同字节复用，异内容阻断。版本资产带 `Cache-Control: max-age=31536000, immutable`（平台上限 30 字节）与 `attachment` 的 `Content-Disposition`。
- 下划线开头的对象前缀与 feed 目录是草稿区（发布凭据可删）：真实发行计划不得使用，演练计划（`"rehearsal": true`）只能使用。发布凭据是只能写这个 bucket、删不了正式区对象的 IAM 子用户；bucket 没有版本控制与对象锁定，不可变性靠条件写入、凭据边界与离线归档。
- `gitea` provider 仍然合法，只作回滚路径：Gitea Release 只承载不可变版本资产，不承载更新清单（1.27.3 没有 `releases/latest/download/<asset>` 路由），发布脚本使用 API 返回的 `browser_download_url`，不靠路径规则拼接。
- 验收测试包指向受控测试通道，不必先发 Release，也不需要本地 HTTPS feed 或 `dangerousAcceptInvalidCerts`：复制 `ops/release/channels/test.example.json` 到 `local/release/test-channel.config.json`，填入通道随机段后用 `npm run tauri -- build --bundles app --config local/release/test-channel.config.json` 出包。完整流程、版本号规则与故障注入见 [受控更新测试通道](./update-test-channel.md)。这类包只允许装在验收机器上，不得上传到任何正式源，也不得计入发行资产。
- `.sig` 是 base64 包裹的 minisign 文本，`minisign -V` 之前必须先 `base64 -d`（直接传原文件会报 `Untrusted signature comment too long`）；清单里的 `signature` 字段用的仍是这层 base64 文本。

### 本机签名构建

发行构建前必须先准备受管 Python 资源（ZP-2026-0158 B）：`npm run build:python` 会按 `ops/authoring/python-runtime.lock.json` 校验并安装到 `src-tauri/resources/authoring/python/`，再由 `bundle.resources` 映射为 `authoring/`。`beforeBuildCommand` 只跑 `npm run build`，不会自动准备或校验该目录：缺失时构建仍成功，但应用内 `authoring_check` 会如实报 `runtime-managed-python: missing`，不计为完整发行。发行前确认 `python-runtime.json` 的版本与目标平台匹配，并按 [ADR 0011](../KB/decisions/0011-managed-python-distribution.md) 在真实安装包上复验组件版本、许可证收集与包体增量（归 ZP-2026-0158 E）。

macOS 使用 `bundle.macOS.signingIdentity: "-"`（ad-hoc）。`@tauri-apps/cli` 2.10.1 通过 `TAURI_SIGNING_PRIVATE_KEY` 读取 base64 编码的私钥。先在受控环境将 `ZPET_UPDATER_KEY_FILE` 和 `ZPET_UPDATER_PASSWORD_FILE` 分别设为密钥文件和口令文件的路径。

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(base64 -i "${ZPET_UPDATER_KEY_FILE:?}" | tr -d '\n')"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat "${ZPET_UPDATER_PASSWORD_FILE:?}")"
npm run tauri:build:macos
```

产物在 `src-tauri/target/release/bundle/`：`macos/z-pet.app`、`macos/z-pet.app.tar.gz` 与 `.sig`、`dmg/z-pet_<version>_aarch64.dmg`。发行构建不得使用 `--no-sign`；构建后必须确认 `.sig` 非空、`codesign -dv` 为 `Signature=adhoc`，并用 `plugins.updater.pubkey` 对 `.app.tar.gz` 验签。CLI 2.10.1 的 `.sig` trusted comment 不含 `version:`，因此 `requireSignedVersion` 目前不能开启。

Windows 构建完成后，将 NSIS 安装包交给受控 macOS 签名环境。在该环境中使用同一组路径变量。

```bash
# 核对取回的 NSIS 安装包的 SHA-256，再将其路径设为 ZPET_WINDOWS_INSTALLER
export TAURI_SIGNING_PRIVATE_KEY="$(base64 -i "${ZPET_UPDATER_KEY_FILE:?}" | tr -d '\n')"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat "${ZPET_UPDATER_PASSWORD_FILE:?}")"
npm run tauri -- signer sign -f "${ZPET_WINDOWS_INSTALLER:?}"
```

CLI 2.10.1 的 `signer sign --private-key-path` 直接读原始 minisign key 文件不生效，必须走上面的 base64 环境变量；签名后把 `.sig` 与 `.exe` 一起取回，并用 `plugins.updater.pubkey` 验签。Windows 构建若在本机触发 updater artifacts 而无私钥，`tauri build` 会以非零退出，但可复用的 NSIS 包已落盘；不能把这次 build 当作全流程成功。

### 版本、分支与 tag 约定

- 不设专门的 release 分支。`dev` 是日常开发分支，`main` 是稳定集成分支；版本 bump（`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`，含各自 lock 文件）走普通任务分支 PR 进 `main`。bump 合入 `main` 后及时把 `main` 合回 `dev`，避免两条线的版本号长期分叉（2026-11-25 曾出现 dev 停在 0.2.3 而 main 已是 0.2.4）。
- 发布标记是在 `main` 的发布提交上打带注释的 `vX.Y.Z` tag 并推送。tag 只是标记：提交、合并和 tag 不触发正式发布，发行仍以发布计划 + `publish-release.mjs --apply` 为准；发布计划记录的源码 commit 必须与 tag 指向的 commit 一致。

### 发布前与产物

- 维护者人工选择待发布的版本、commit 和 stable 渠道；提交、合并和 tag 不得自动创建正式 Release、上传正式资产或推进更新清单。
- 每次发行都在发行说明中用几句话写清旧版用户升级后能获得什么、哪些用户值得升级，以及升级入口和适用条件。涉及数据变化时，说明哪些旧数据在升级后可以继续使用，以及需要提前备份或手动迁移的内容。
- 在受控环境按固定 commit 完成 macOS Apple Silicon 与 Windows x64 构建，并保留构建日志、版本、架构和产物文件名。Windows 构建不依赖已下线的 CI runner。
- 打包前运行 `npm run release:rust-notices -- --check`，复核 Cargo 依赖清单生成结果。Cargo 锁文件或发行功能变化后用 `npm run release:rust-notices -- --write` 再生成并审阅差异。构建工具链或原生链接输入变化时，按 [原生组件通知](../../src-tauri/resources/dependency-notices/NATIVE-BINARY-NOTICES.txt) 刷新对应上游正文。解包核对 `licenses/dependencies/` 和 Windows 的 `licenses/windows-installer/` 中文本、署名及源码入口。
- 首版官方渠道为 macOS `.app` / `.dmg` 与 Windows NSIS `.exe`；不上传 MSI，不承诺 Linux 官方更新。macOS 使用 ad-hoc 签名，Windows 不做 Authenticode 签名；这些平台签名边界不能替代 updater `.sig` 硬门禁。
- 每个平台都必须有安装包、updater artifact 与非空 `.sig`。确认 updater 公钥与当前应用配置一致。私钥、口令和上传凭据由维护者在受控发布环境提供。发行验签记录包括校验结果、公开的 key id 与脱敏验收证据。
- 资产目录必须能被发布计划直接消费：`z-pet_<version>_aarch64.app.tar.gz` 与 `.sig`、`z-pet_<version>_aarch64.dmg`、`z-pet_<version>_x64-setup.exe` 与 `.sig`。缺一个平台、缺签名、混入其它版本文件名或 MSI 时 `publish-release.mjs` 在联网前就失败。
- 需要单独生成清单（例如只做本地核对或预演）时用：`npm run release:manifests -- --version <version> --artifact-dir <dir> --channel stable --source oss-primary:oss:https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com --output-dir <manifest-dir>`。冻结的首发只启用一个来源；未启用的来源不需要仓库、URL、凭据或网络。

### 客户端和真实包验收

- 按 [ADR 0005](../KB/decisions/0005-macos-apple-silicon-only.md) 核对 macOS 安装包仅含 Apple Silicon 主程序，`Contents/Info.plist` 的 `LSMinimumSystemVersion` 和主程序的 `LC_BUILD_VERSION` 中的 `minos` 均为 14.0。首次提高最低系统版本的发布说明应明确列出新要求。
- 在真实 macOS 包上验证首次安装允许步骤、ad-hoc 签名、应用内更新和更新后重启；发布说明记录系统安全提示，不把 updater `.sig` 当作 Developer ID、notarization 或 Gatekeeper 通过证明。
- 在真实 Windows NSIS `.exe` 上验证首次安装、同版本重装、原位升级、降级提示、应用内更新和重启；普通同版本重装 / 升级应直接复用现有安装目录，降级保留确认页，安装过程不得删除应用数据。发布说明记录未知发布者 / SmartScreen 及额外确认步骤，不声称 Authenticode 已签名。
- Windows 安装包带有 VC++ 运行库时，验证无同意记录的用户在首次安装或 passive 更新前能查看并同意微软条款。取消更新应保留原安装并按 updater 参数重启旧版。已记录同一版条款的用户可以继续 passive 或静默安装。条款版本变化时，验证旧记录会触发重新确认。[随包条款来源](../../ops/authoring/python-licenses/README.md#windows-visual-c-runtime)
- 只启动桌宠验证后台检查、逐版本提醒与去重，核对菜单栏 / 托盘未读点、控制台详情和关闭自动检查后的手动检查。验证下载进度、下载完成后不自动退出、重试和失败恢复。验证当前版本在签名错误、清单失效、包不可达、持续低速时仍可运行。[受控通道验收步骤](./update-test-channel.md#验收)
- 首期只有一个 endpoint：不可达时必须明确报错并可手动重试，不循环切自己、不自动退出，已安装版本保持可用。验收网络中可以完全阻断 GitHub 域名并断言首期 updater 不发任何 GitHub 请求。Linux 自行构建时更新服务应返回 `unsupported` 且不访问官方清单。
- 旧客户端迁移边界：已经分发的旧包按其自身配置查询源。旧包主源成功返回"无更新"时不会再查镜像，因此不能声称换静态 feed 就覆盖所有旧包；核清已分发版本，必要时在主源保留过渡清单或提供人工安装入口。
- 更新前确认 app local data、套组、偏好、聊天历史和凭据已持久化；更新后读取结果与更新前一致。未完成真实 macOS / Windows 包验收时不得把任务或发行标记为完成。
- 从窗口执行路径的旧版本（0.2.4 及更早）升级到宿主轮次版本：旧会话只读保留，发送落入当前套组的新宿主会话；需要保留上下文的旧历史用一次性迁移工具处理。回退旧版本之前必须先用新版本 `--export-profile` 留一份升级后的导出——恢复按分区整体替换，升级后新增的宿主会话不在升级前的备份里。每次切换（回退或再切回）之前都要用当时正在运行的版本导出一次，两次导出之间新增的内容才会被带过去。[ZP-2026-0195.7 验收报告](../material/reports/pi-hosted-chat-rollout-acceptance-2026-12-06.md#升级与回退演练)

### 发布回执

- `publish-release.mjs` 把脱敏回执写到 `local/release/receipts/<version>-<stamp>.json`：版本、源码 commit、来源 provider 与身份（OSS：bucket、对象键、URL；Gitea：仓与 Release）、资产 URL 与 SHA-256、签名 key id、每阶段状态、匿名回读与验签结果、旧新 feed 摘要、未覆盖范围。访问密钥、token 与测试通道随机段不写入回执。
- 回执中的失败状态要区分：Release 已公开但公告未推进、公告已推进但回读失败（先回读实际版本再决定，不盲目重发或回退）。真实安装 / 更新 / 重启结果与剩余风险另写入脱敏发布说明；截图和原始包不入 Git。
- 任一 P0 验收失败、签名失败、资产缺失、公告回读不一致或数据连续性失败，都必须阻止正式发布并修复后重新执行本节全部门禁。

### 存量迁移、下载索引与同版本 feed 改写

这三条路径都不发新版客户端，ZP-2026-0190 用它们把已公开的发行从 Gitea 搬到 OSS。

- **存量迁移** `npm run release:migrate -- --manifest <migration.json> [--apply]`：清单给出公开 Gitea 发行仓、要迁的版本与各自的源码 commit、目标 OSS 源和归档目录。运行时匿名读取发行与附件，每个版本先取回归档目录、按正式发布的同一套检查校验（身份、updater 验签、DMG 载荷），全部通过后才做条件写入、匿名回读与索引发布；live feed 手头的每个包都必须在迁移清单里。默认 dry-run 只读。归档含 `manifest.json`、`SHA256SUMS`、`feed-before/latest.json`、`releases/<tag>.json` 与各版本文件，`npm run release:migrate -- --verify-archive <dir>` 逐个核对摘要。
- **归档重建** `npm run release:rebuild -- --archive <dir> --server <gitea> --target <owner>/<repo> [--apply] [--publish]`：按归档在指定的 Gitea 仓重建 Release、tag、说明与附件，逐个回读比对摘要。仓必须已存在，建仓与删仓不在这个工具里；归档的来源仓默认拒绝。它既是发行仓删除后的回滚路径，也是删除前的演练。
- **同版本 feed 改写** `npm run release:rewrite-feed -- --plan <release-plan.json> --expect-manifest-sha256 <sha256> [--apply]`：只把 live 清单里各平台的 `url` 换成 OSS 地址。本地先证明 live 清单就是操作者准备时的那一份（哈希一致）、每个包在新地址上与现网逐字节一致且验签通过、除 `url` 外没有任何差异；远端在与发布相同的 `.publish.lock` 内重新读取并核对旧清单哈希与版本后才原子替换。基线不符、已被改写或并发修改都拒绝并落回执。
- **下载页索引** `<assetBaseUrl>/index.json`（`Cache-Control: no-cache`）：给人看的版本列表，`latest.json` 仍是机器 feed。按版本降序列出 `version`、`pubDate`、`notes`、`sourceCommit` 与 `assets`（`platform`、`kind`、`name`、`url`、`size`、`sha256`；Windows `.exe` 只列一次，`kind` 为 `installer`）。它是 bucket 里唯一可变的对象，用 `If-Match` CAS 更新，同版本异资产拒绝覆盖；只在该版本所有资产匿名回读通过后发布，且先于 feed。bucket 目前没有配置 CORS，跨域读取它的页面需要先配 CORS，或由服务端转读。

## 硬门禁（任何一项失败都不得发行）

1. **AI 模型配置发行 E2E（ZP-2026-0093）**：

   ```bash
   npm run ops:ai-release-e2e
   ```

   - 在每次运行唯一的隔离 identifier + 隔离 HOME 下，结合仅监听 `127.0.0.1` 的 loopback provider fixture（动态端口，无真实网络 / Key / 账单）运行核心六组动作（完整运行还包含模型池四阶段、connection-entry 与五个故障注入动作）：`fresh → configure → restart → cross-window → backup → cleanup`。
   - 故障注入（ZP-2026-0084）是同一入口的一部分：`fault-seed → fault-load-timeout → fault-settings-read-denied → fault-settings-write-denied → fault-restart-consistent`。读 / 写失败是隔离 profile 上的真实文件权限故障（POSIX chmod / Windows icacls、attrib），注入后必须自检"同一用户已被拒绝"，无效注入（如 root 运行）直接判失败；加载超时无文件系统手段，改在 canonical store seam 上延迟 / 挂起首个 attempt。断言覆盖 degraded → 重试 → 晚到恢复 → 冷启动一致，以及写失败必须抛原生 IO 错误且不落盘。凭据文件权限故障不注入（Rust 层读写前会重设 0700 / 0600，chmod 会被应用自己治好）。
   - macOS Apple Silicon 与 Windows x64 各跑一次当前工件；先校验随包 Node / Pi manifest、全部文件哈希和真实 worker ready。系统 Node、自定义运行时覆盖和源码资源回退不能作为通过证据。
   - 任何动作内的检查失败、回执缺失 / 格式错误、进程异常、编排层 fixture / secret 断言失败或扫描不完整，脚本以非零码退出并输出 `release gate must block`；此时不得打 tag、不得发布安装包。
   - 通过后把脱敏报告（`local/e2e/ai-release-e2e/<timestamp>/report.md`）的关键结论摘录进发布说明草稿：平台、版本 / commit、入口命令、通过的动作与检查数、未覆盖平台与剩余风险。原始报告与截图不入 Git；持久脱敏摘要可按 material 规则入库。
   - 覆盖矩阵与边界见 [ZP-2026-0093](../tasks/done/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md)；fixture 行为契约见 `ops/ai-loopback-provider-fixture.mjs` 与其测试。

2. **宿主聊天 WebView 验收（ZP-2026-0195.7）**：

   ```bash
   npm run ops:hosted-chat-webview-e2e
   ```

   - macOS Apple Silicon 与 Windows x64 各跑一次当前源码。Windows 需要在交互式会话里运行（WebView2 不在会话 0 创建窗口）。使用隔离 identifier、隔离 profile 与回环 Chat Completions 夹具，不访问真实网络。
   - 覆盖完整聊天与快捷输入的新建两轮、真实窗口销毁后重开并回复普通询问、跨窗停止、A/B 并行与桌宠投影、切换桌宠、删除活动会话、流式回复中强制结束应用进程后以同一 profile 重开。发行包没有窗口执行路径，开关只能让聊天不可用，这项失败等同聊天不可用。
   - 跨版本升级与回退用 `node ops/upgrade-drill/run.mjs --old-tree <上一发行版本的源码树>` 演练，旧树须是仍在窗口执行路径上运行的版本。

3. **既有持久化门禁**：

   ```bash
   npm run ops:ai-persistence-e2e   # 保存 → 冷重启读回（ZP-2026-0084）
   npm run ops:preferences-e2e     # preferences 隔离 canonical（ZP-2026-0069）
   ```

4. **仓库通用门禁**：

   ```bash
   npm test
   npm run build
   npm run docs:check
   ```

   Rust 侧按变更范围补 `cargo test --lib`（发行前至少在打包目标平台各跑一次）。

   Windows x64 上 `cargo test --lib` 目前不能直接运行：库测试可执行文件没有嵌入 common-controls v6 清单，导入 `TaskDialogIndirect` 失败，进程以 `0xC0000139` 退出。先 `cargo test --lib --no-run`，在生成的 `z_pet_lib-<hash>.exe` 旁放一份声明 `Microsoft.Windows.Common-Controls` 6.0 的同名 `.manifest`（必须在首次启动前放好），再直接运行该文件；它要留在 cargo target 目录里，因为测试按可执行文件的位置判断开发检出。会话 0 里另有 22 项依赖符号链接权限或 POSIX 路径语义的既有测试失败，按名称登记即可。实测见 [ZP-2026-0195.7 验收报告](../material/reports/pi-hosted-chat-rollout-acceptance-2026-12-06.md#工程检查)。

## 真实 Provider 补充验收（可选，不能替代门禁）

真实账号只作为显式补充证据：由维护者手工在真实安装包上完成一次「保存 Key → 重启 → 首条消息」与一次「错误 Key → 修复」。不得把真实账号结果记录为密钥、正文或截图；provider 波动 / 限流导致的失败记录为「未验证」，不得用 loopback 结果冒充。

## 报告要求

- 每次发行保留一份脱敏 E2E 报告（本地 `local/`，不入库），发布说明只引用结论摘要。
- 报告必须记录：平台与架构、应用版本 / commit / dirty 状态、Pi SDK / Node / worker 协议与工件哈希、入口命令、各动作状态、失败恢复路径、逐 token 扫描完整性（含 WebView 持久网页存储）及唯一 credentials.json 排除项、未覆盖平台 / 场景与剩余风险。筛选运行最多为 partial-pass，不能作为完整门禁回执。
- 任何 P0 场景失败：先修复再重跑全量门禁；不允许以单项重跑通过替代全量。

## 当前已知边界（发布说明需如实声明）

- 2026-10-26 的 macOS Apple Silicon / Windows x64 当前 Pi 路线均已完整通过 11 动作；版本、工作区状态与剩余范围见[持久报告](../material/reports/pi-ai-release-gate-repair-2026-10-26.md)。此回执不替代候选发行 commit 的重新构建与验收。Linux 不在官方发行安装包范围。
- ZP-2026-0195.7（2026-12-06）：双平台 WebView 场景、性能对照与升级 / 回退演练在隔离标识的调试构建上完成；安装包级只做了 `z-pet-ci` 验收包的安装、随包运行时核对与真实 provider 验收，正式标识的候选安装包只记录了哈希，没有做安装器级的升级 / 降级。宿主路径每轮拉起会话 worker，首段正文比旧窗口路径慢约 60–65 ms（macOS）与 120–290 ms（Windows），每个会话 worker 的常驻内存高约 1–1.6 MiB。
- DComp 渲染模式按仓库约定不作为默认发行门禁。
- 安装器级安装 → 卸载 → 重装链路未纳入本门禁（使用隔离 debug .app / 独立 Windows 工件布局）。
- 聊天窗口 GUI 级键盘输入自动化未纳入（消息经生产 DOM composer 与 Pi streaming 发送）。
- 持久化加载超时 / 凭据文件权限失败 / 磁盘写入失败的实机注入由单元与 bootstrap 测试覆盖，未在桌面 E2E 注入。
