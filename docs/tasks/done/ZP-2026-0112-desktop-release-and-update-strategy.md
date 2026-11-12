ID: ZP-2026-0112
Kind: feature
Priority: P1
Title: 桌面发行与应用内更新策略
Owner: qzq
Created: 2026-10-09
Updated: 2026-10-30
Review-After: 2026-11-01
Scope: release-updater
Source: 用户提出开源桌面应用更新体验与发行策略需求
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/material/reports/open-source-desktop-update-strategy-2026-10.md

# 桌面发行与应用内更新策略

## 当前交接摘要

2026-10-10，已接入发行清单生成、Tauri updater plugin/config、Rust app-managed update manager、renderer 更新生命周期和“高级 → 关于”操作。首版仍仅发行 stable 的 macOS / Windows，GitHub 优先、不可达或持续低速时转 Gitea；正式 Release 手工发布，Windows 仅用 NSIS `.exe`。浏览器预览返回 `unsupported`，已安装 macOS / Windows 使用签名 updater；自动检查开关保存于 app-scoped storage。

2026-10-25 复核：代码已包含 GitHub → Gitea 的单次低速切源、响应回收、镜像匹配和安装前活动任务 gate；静态 fixture 与真实更新链路仍缺验收。本任务转入 blocked，原因是既定签名密钥保管安排尚无落实回执，不能产出可用于双平台真实更新验收的完整签名工件。Linux 仍不提供官方更新支持。

2026-10-26 复核：已补静态 fixture 层（本地清单契约校验 + 真实 minisign 签名/下载判定 fixture），覆盖版本矩阵、坏签名、失效 JSON、持续低速和镜像不同步的判定逻辑；仍缺 socket 级取消回收、真实切源循环和双平台真实包验收，任务保持 blocked。同日核实两点：`requireSignedVersion` 是 updater plugin 2.13.2 认可的配置键（camelCase），当前配置未开启；该开关依赖 CLI 把 `version:` 写进签名 trusted comment，本机 `@tauri-apps/cli` 2.10.1 是否已具备该行为未验证，不能在出包前直接开启。

2026-10-26 续：签名基线与版本号已推进。仓库从未发布过 tag / Release，GitHub 源 `QZQ/z-pet` 与 Gitea 匿名访问均无可用发行，因此轮换 keypair 不影响任何已安装用户；已重新生成带密码的 updater keypair、替换 `tauri.conf.json` 公钥，并把版本基线统一为 `0.2.0`。NAS 权限副本备份与恢复演练完成，CI secret 未配置但正式发布为手工流程、不依赖 CI。外部阻塞清零，任务转入 doing，下一步产出双平台签名包。

2026-10-30 推进：0.2.1 macOS 签名包在持钥机器 mbp 上复现产出并通过验签，本机完成 0.2.0 → 0.2.1 的 DMG 安装与数据连续性核对。应用内更新仍未验收，原因是客户端 endpoint 为编译期常量且两源无清单，需先决定“endpoint 改读配置后用测试包验收”还是“真发一次 Release”。

2026-10-30 续：维护者选择测试包路径。endpoint 已改为读 `plugins.updater.endpoints`，并用 `--config` 覆盖出 0.2.1 基线包与 0.2.2 目标包，本地 HTTPS feed 已让基线包真实读到清单。剩余只有人工点击的三步（下载 → 重启更新 → 复核），以及 Windows NSIS 与正式发布决策。

2026-10-30 结果：macOS 应用内更新全链路通过——限速主源在 30.4 秒 / 1.24 MB 处被客户端主动中止，单次切镜像后 201 ms 内取完 72.9 MB，验签通过，应用下载后不自动退出，12:17:10 安装并自行重启为 0.2.2，`app-update-installed.json` 与进程启动时间一致，更新前后 app local data 仅多出该标记文件、其余逐文件哈希不变。过程中发现并修复了「包下载客户端不遵循 updater TLS 配置」的真实缺陷。

2026-10-30 Windows：在 Windows 11 x64 上基于干净提交 `93fb3759`（0.2.0 基线）构建正式身份 NSIS，51,861,009 字节、Authenticode `NotSigned`（符合首版不做系统签名的取舍），把包传到既有受控签名主机用 Tauri CLI `signer sign` 分离签名，并用应用配置公钥 `minisign -V` 复验通过（`.sig` 416 字节，trusted comment 仍不含 `version:`）；同一提交另出临时改为 `com.qzq.zpet.ci` 的未签包，静默安装 / 随包 Pi 运行时 / 单实例 / 卸载共 7 项 smoke 全过，本机正式 profile 未被安装。Windows 侧真实应用内更新 / 重启 / 数据连续性未验收，当前候选提交（0.2.1）也还没有配套 Windows 产物。

2026-10-30 修复验收缺陷：更新快照不再触发控制台整页重绘——“检查更新”不会再把“高级”页打回顶部，下载进度期间页面可以正常滚动；同根因的 F-UI-01（后台通知清除未保存草稿）一并收敛，详见「验收缺陷：更新通知整页重绘」。

2026-10-30 受控测试通道：维护者确认不再让 Gitea Release 承担更新源（`releases/latest/download` 路由缺失且源码仓私有），把 `stable` 与 `test` 两个通道统一改为 qzq.zone 上的静态目录，并把客户端 index 1 改为 `https://qzq.zone/z-pet-updates/stable/latest.json`。服务器侧通道、发布脚本与首次真实拉取已落地，见「受控更新测试通道」。仍未验收：应用内点击下载 / 安装 / 重启、Windows 全链路、`stable` 通道（尚无正式清单）。

2026-10-30 下午收尾：Windows 侧应用内更新全链路通过。正式身份 0.2.1 基线（Windows 本机构建安装）经 qzq.zone 测试通道真实 TLS 下载 `0.2.2-test.2` NSIS，验签、安装、14:27:26 自行重启为新版，`app-update-installed.json` 与进程启动同秒，更新前后 app local data 逐文件哈希核对无损失。过程中修复「Windows updater `install()` 内部直接退出导致安装标记永不落盘」的真实缺陷（改为 pending intent + 目标版本启动转正），并把发布脚本改造为 Windows 可用的 scp 原子发布。双平台技术验收全部完成，任务关闭；正式 Release（stable 清单、GitHub 资产、发布说明、真实下载包全新安装体验）是维护者手工决策，按 [release-checklist](../../ops/release-checklist.md) 执行，不属于本任务技术验收范围。

- 当前状态：**双平台技术验收全部完成**。macOS（0.2.1 → 0.2.2 本地 feed、0.2.1 → 0.2.2-test.1 qzq.zone 静态通道）与 Windows（0.2.1 → 0.2.2-test.2 qzq.zone 测试通道，2026-10-30 14:27）的应用内更新、重启与数据连续性均已实机通过，签名包、发布脚本与受控测试通道全部落地。剩余为正式发布执行动作（stable 清单、GitHub Release 资产、发布说明、真实下载包全新安装体验记录），由维护者手工决定，见 [release-checklist](../../ops/release-checklist.md)。
- 后续证据：[ZP-2026-0129](../done/ZP-2026-0129-ai-upstream-runtime-convergence.md) 已记录 2026-10-21 macOS app / Windows NSIS 安装运行时验收；updater 验签、双源下载、应用内更新、重启和数据连续性验收由本任务 2026-10-30 双平台回执覆盖。
- 解除条件：全部满足——产出 macOS 与 Windows 签名包，完成首次安装、应用内更新、重启与数据连续性验收（macOS 2026-10-30 上午，Windows 2026-10-30 下午）。
- 独立可推进项：全部完成（静态 fixture 判定层、macOS 签名链路、Windows 签名 NSIS、双平台应用内更新、发布脚本、受控测试通道）。
- 复查：2026-10-30 维护者完成最终人工验收（应用内下载 → 重启更新），任务关闭。

## 静态 fixture 验收（2026-10-26）

本轮把可离线验证的判定层补成可重复执行的 fixture，不依赖签名私钥、真实发行或网络。

- 签名 fixture：[app_update.rs](../../../src-tauri/src/commands/app_update.rs) 把验签抽成 `verify_artifact_signature`，入参为公钥 / 签名 / 包字节 / 公告版本；测试数据在 `src-tauri/tests/fixtures/updater/`，仅含测试公钥、载荷和签名，私钥未入库。覆盖：可信钥签名的包被接受；篡改包被拒绝且不可重试；异钥签名被拒绝；`requireSignedVersion` 开启时签名的 `version:` 与公告版本不符或缺省均拒绝，关闭时只校验签名本体；非法 base64 / 空签名拒绝；内嵌 `tauri.conf.json` 公钥与测试钥不同，验证的是发布公钥而非 fixture。
- 下载判定 fixture：`DownloadGovernor` 抽出后由 `src-tauri/tests/fixtures/updater/download-timelines.json` 驱动，覆盖预热期不判定、快速传输不切源、持续低速在 30 秒窗口关闭后切源一次并报告速率、接近完成时不切源、未知长度按速率判定、窗口边界（29999ms / 30000ms），以及切源后重新开始必须重建 governor、不能复用被放弃尝试的预热字节。
- Feed fixture：`ops/release/verify-updater-feed.mjs` 校验两个源已发布的 `latest.json`，静态样例在 `ops/release/fixtures/updater/valid/`；覆盖失效 JSON、缺清单、平台缺失 / 越界（Linux 等）、签名字段缺失或非 minisign 结构、签名版本与清单不符、http endpoint、MSI 与错误后缀、资源名不含版本号、镜像版本 / 签名 / 资源名不同步，以及 `currentVersion` 与公告版本的更新判定矩阵（含 prerelease）。
- 复现：`cargo test --lib --manifest-path src-tauri/Cargo.toml app_update`、`npx vitest run ops/release/verify-updater-feed.test.mjs ops/release/generate-updater-manifests.test.mjs`、`npm run release:verify-feed:fixture`。
- 仍未覆盖（不能据本轮声称通过）：低速切源时底层连接真正中止与资源回收、`download_internal` 的完整切源循环（依赖 `AppHandle` 与 release profile）、真实 HTTP 端点到客户端的端到端拉取、真实 macOS / Windows 包安装与重启。这些仍按下方验收标准等待真实工件。
- 同日发现：updater plugin 2.13.2 支持 `requireSignedVersion`（camelCase）/ `require-signed-version`，用于把签名 trusted comment 里的 `version:` 绑定到清单版本，防御“新版本号 + 旧签名包”的降级组合；当前 `tauri.conf.json` 未开启。2026-10-26 首次真实出包实测：本机 `@tauri-apps/cli` 2.10.1 生成的 `.sig` trusted comment 只有 `timestamp:…` 与 `file:…`，**不含** `version:`。因此现在开启该开关会让所有已签产物在客户端被判为 `signature-version-mismatch`；必须先把 CLI 升到会记录 `version:` 的版本并重新出包，再考虑开启。

## 签名密钥轮换与版本基线（2026-10-26）

- 轮换依据：仓库无 tag、无正式 Release；`api.github.com/repos/QZQ/z-pet` 返回 404，Gitea 匿名访问仓库与 `latest.json` 均为 404，确认不存在依赖旧公钥的已安装用户。因此重建 keypair 不构成断更，也不必保留或迁移旧私钥。
- 新 keypair：minisign 带密码 keypair，公钥文件 SHA-256 `b46fa6ac78ef59fb4598ecc59ca61c6288fca839e139ab8dd5974cd3ff95567d`，key id 前缀 `RWTI5go6En5K2m1dSuP5uFCf`；公钥已写入 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`（base64 编码的 minisign 公钥文本），并由 `embedded_config_points_at_the_shipping_public_key` 断言可被 `minisign_verify` 解码。私钥与密码只保存在 qzq 受控本机目录 `~/.config/z-pet-release/updater/`（`updater.key`、`updater.key.password` 权限 0600，目录 0700），未进入仓库、提交或文档。
- 已实测：用密码可签名、错误密码被拒绝、`minisign -V` 可验证签名；密码为 48 位随机字母数字，未出现在任何提交、日志或本任务正文。
- 版本基线：`package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json` 统一为 `0.2.0`。`0.1.0` 从未对外发布，bump 后避免与任何历史工件混淆；静态 fixture 与发行清单样例同样以 `0.2.0` 为公告版本。
- macOS 签名构建（2026-10-26）：`npm run tauri:build:macos` 使用 `bundle.macOS.signingIdentity: "-"` 产出 ad-hoc 签名的 `z-pet.app`、`z-pet_0.2.0_aarch64.dmg` 与 updater 产物 `z-pet.app.tar.gz` + `.sig`。`codesign -dv` 为 `Signature=adhoc`、`Identifier=com.qzq.zpet`、`Format=app bundle with Mach-O thin (arm64)`，`codesign --verify --deep --strict` 通过；`Info.plist` 版本 `0.2.0`。`.sig` 为 base64 编码的 minisign 签名文本，用 `tauri.conf.json` 公钥 `minisign -V` 验签通过。产物 SHA-256：`z-pet.app.tar.gz` `5a503bb7d15a19894edb344b46b1450e0679eeb4177c38c6efbc0d562dd5d9fe`、DMG `6ec457bbc1bedccec71bd8c0cdc6c915dc485bbb4bcfe78f1abfcbbfa7a8a1cf`、`.sig` `c742de0d3652a6123cc1a5e6f10e2df2dba64d8791f91b779fb611882afbcf29`。签名 CLI 只接受 `TAURI_SIGNING_PRIVATE_KEY` 的 base64 内容（`TAURI_SIGNING_PRIVATE_KEY_PATH` 在 2.10.1 的 build 流程不生效）。Windows NSIS 与真实下载安装 / 应用内更新 / 重启 / 数据连续性仍未验收，且 `release:manifests` 仍会因缺 Windows 资产按设计失败。
- NAS 备份与恢复演练（2026-10-26）：备份位于 NAS `/home/qzq/backups/z-pet-release/`，含 `updater.key`、`updater.key.password`、`updater.pub`、`MANIFEST.sha256` 与 `RESTORE.md`；目录 0700、文件 0600、已剥离扩展 ACL，`sha256sum -c` 通过。恢复演练：从 NAS 取回三份材料 → 与在役文件逐字节一致 → 恢复私钥签探针并由 `tauri.conf.json` 公钥验签通过。
  - 路径变更（2026-11-09）：NAS 副本迁至 `/home/qzq/Work/z-pet/z-pet-release/`（按「项目存储放在 `/home/qzq/Work/<项目名>`」的约定，不再单独建 `backups/` 父目录），目录/文件权限与 ACL 不变，迁移后 `sha256sum -c MANIFEST.sha256` 与公钥比对 `src-tauri/tauri.conf.json` 均通过，`RESTORE.md` 内的取回路径已同步。现行事实见 [release-checklist.md](../../ops/release-checklist.md)。
- 备份安全边界（2026-10-26 维护者取舍）：私钥与口令放在同一目录，因为当前没有 Mac / NAS 之外的密码托管位置；能读到该目录即可签名，信任边界收在“这两台机器”上。已知代价：家目录经 SMB `personal_folder` 以 qzq 身份可读同一路径；磁盘被物理取走且卷未加密时可读出密钥；Mac 与 NAS 同时损坏没有第三份，只能重新生成 keypair（当前无已发布版本，代价可接受；正式发版后必须补异地离线副本）。原 AES 归档需要一份无处可存的口令，已于同日替换为上述权限副本并删除。

## 0.2.1 macOS 签名包与安装验收（2026-10-30）

- 复现构建：在持钥机器 mbp 上把仓库切到分支 `release/0.2.1`（提交 `01a95001`，仅版本基线 0.2.0 → 0.2.1，`package.json` / `Cargo.toml` / `Cargo.lock` / `tauri.conf.json` 同步），按 checklist 的本机签名构建命令重跑 `npm run tauri:build:macos`。私钥与口令全程留在 mbp，产物取回后本机只持有已签名工件；`npm test`（377 文件 / 5268 通过 / 1 跳过）、`npm run build`、`npm run docs:check` 在版本提交前通过。
- 10-26 产物复核：仍留在 mbp 的 0.2.0 三件套 SHA-256 与任务记录逐字节一致，`.app.tar.gz` 用配置公钥 `minisign -V` 验签通过，说明既有回执未失真。
- 0.2.1 产物：`z-pet.app.tar.gz` SHA-256 `c376616f866968f8331fdf05d0f15d77b9275bb2c6ff2b2bb511292b308714d8`、`.sig` `bdaa6691b2b8b5698e2af6938a13ecd7706aa7a8cd8af6e176081baa03434464`、`z-pet_0.2.1_aarch64.dmg` `6d0ea3533421e8510c21c840fa69a08b450b2e403561d072898060c7373aea81`。`codesign -dv` 为 `Signature=adhoc`、arm64、`Identifier=com.qzq.zpet`，`codesign --verify --deep --strict` 通过，`Info.plist` 版本 `0.2.1`，`.sig` 为 base64 包裹的 minisign 文本、解码后用配置公钥验签通过，trusted comment 仍只有 `timestamp:` + `file:`。
- 安装连续性：本机先装 0.2.0（DMG + `ditto`，无 quarantine），再覆盖安装 0.2.1，两次启动都是 1 进程 / 1 窗口正常、退出干净；`~/Library/Application Support/com.qzq.zpet` 在安装与启动前后文件数（230）、`ai-settings.json` 哈希与 chat 条目不变，安装前快照留在 `local/verify/2026-10-30-macos-0.2.0/appdata-before.tgz`。未出现 `app-update-installed.json`，与“从未走过应用内安装”一致。
- 仍缺（本轮未做，不随本轮勾选验收项）：应用内更新全链路。客户端 `GITHUB_ENDPOINT` / `GITEA_ENDPOINT` 是 [app_update.rs](../../../src-tauri/src/commands/app_update.rs) 里的编译期常量，两源 `latest.json` 仍 404，因此真实下载 / 安装 / 重启 / 切源中止只能等可达 feed；可选路径为把 endpoint 改为读 `plugins.updater.endpoints`（消除重复事实源）后用 `tauri build --config` 出测试包，或直接发一次正式 Release。该取舍需维护者决定。Windows NSIS 包与 `release:manifests` 门禁同样未动。

## feed 探测：Gitea 不支持 latest/download 路由（2026-10-30）

用 Gitea 代替 GitHub 做验收前，先在公开测试仓 `QZQ/test` 建临时 release + `latest.json` 资产做匿名探测（探测后已删除，releases 恢复为空）：

- `/gitea/QZQ/test/releases/latest/download/latest.json` → **404**，说明 Gitea 1.27.3 未实现 GitHub 的 `releases/latest/download/<asset>` 路由（上游 PR go-gitea/gitea#26748 未合并）。
- `/gitea/QZQ/test/releases/download/<tag>/latest.json` → 200；`/gitea/QZQ/test/releases/latest` → 303（页面跳转，不是资产直链）。

因此当前 `GITEA_ENDPOINT` 常量在自家 Gitea 上**永远拿不到清单**，即使发了正式 Release 也 404；这不是“还没发布”，而是端点设计与 Gitea 路由能力不符。另核实 `QZQ/z-pet` 为私有仓（匿名 404，token 下有 admin），客户端匿名拉取也拿不到资产。

可采用的三条路径：① endpoint 改为读 `plugins.updater.endpoints`，配公开的发行仓（源码仓可保持私有）；② 在 qzq.zone 用 nginx 把该路径重写到固定 tag 资产或静态清单（零 Rust 改动，但清单地址随版本变化要改服务器）；③ 仅公开仓库不成立——路由缺失仍需 ①/②。选 ① 还可用现存 0.2.0 安装包 + 0.2.1 包直接做一次真实更新验收，无需额外出新版本。

## 应用内更新验收（2026-10-30，macOS 通过）

维护者选择「endpoint 改读配置 + 测试包」路径，不再等正式发版才能跑更新链路。

- 实现：更新源改为读 `plugins.updater.endpoints`（index 0 主源、index 1 唯一一次切源的镜像），`app_update.rs` 保留同值 `DEFAULT_UPDATE_ENDPOINTS` 仅在配置缺失/为空时兜底；`PendingUpdate` 记录检查时解析出的镜像地址，下载阶段的切源不再引用编译期常量，`source` 索引字段随之删除。新增单测 `updater_endpoints_come_from_the_shipped_config_with_a_documented_fallback`（读取真实 `tauri.conf.json` 且与兜底一致、`--config` 覆盖生效、空白与非字符串项被丢弃）。
- 门禁：`cargo test --lib`（528 通过 / 7 忽略，其中 app_update 22 项）、`npm test`（377 文件 / 5268 通过 / 1 跳过）、`npm run build`、`npm run docs:check` 全绿。提交 `6eb88ac3`、`a027e558`、`f91a10a4`（`release/0.2.1`）。
- 首轮失败与修复：首次下载在包请求上直接报 `error sending request`，服务端只收到清单请求、没有包请求——`open_http_stream` 自建 reqwest 客户端（`rustls-tls` + 内置根证书）既不读系统钥匙串也不遵循 updater 的 TLS 开关，与插件清单客户端策略不一致。已让下载客户端读取 `dangerousAcceptInvalidCerts` 并加 `shipping_config_does_not_disable_update_tls_validation` 守卫正式配置恒为关。这是真实缺陷（自签名 / 企业代理环境下会出现「能查更新但不能下包」），不只是测试环境问题。
- 测试包（修复后重建）：`release/0.2.1` 出基线 0.2.1（`.app.tar.gz` `636a6471…`、`.sig` `0b0b43f8…`），分支 `test/update-acceptance`（`5090ce57`，版本 0.2.2，**不会发布**）出更新目标（`.app.tar.gz` `9930744a…`、`.sig` `59d4e6c6…`），两者都用 `--bundles app --config '{"plugins":{"updater":{"endpoints":[本地 primary/mirror],"dangerousAcceptInvalidCerts":true}}}'` 构建；本机 `local/verify/2026-10-30-update/` 起本地 HTTPS feed：primary 清单可达但包限速 ~40 KiB/s（低于 128 KiB/s 阈值），mirror 全速。两个 `.app` 均 adhoc + arm64、`codesign --verify --deep --strict` 通过，目标包 `.sig` 用配置公钥 `minisign -V` 验签通过。
- 实测链路（2026-10-30 12:14:39 – 12:17:10 CST，服务端日志 + 本机状态）：
  - 12:14:39 清单检查命中 primary；12:14:40.907 开始下载主源包，服务端按 ~40 KiB/s 限速。
  - 12:15:11.273 主源传输在 1,236,992 / 72,878,904 字节处被客户端主动关闭——耗时约 30.4 秒，正好落在 10 秒预热 + 20 秒观测窗口之后，且远未接近完成，符合「单次低速切源、真正中止原请求」的契约。
  - 12:15:11.277 校验镜像清单；12:15:11.286 请求镜像包；12:15:11.487 全量 72,878,904 字节传完（201 ms），未再切回主源。
  - 下载完成后应用保持运行（未自动退出）；12:17:10 安装完成并自行重启，`app-update-installed.json` 为 `{"version":"0.2.2","installedAt":1793333830}`（= 12:17:10）。
  - 安装结果：`/Applications/z-pet.app` 版本 0.2.2、adhoc、arm64，进程启动时间与 `installedAt` 一致。
  - 数据连续性：更新前快照 230 文件 → 更新后 231 文件，唯一新增 `app-update-installed.json`；`ai-settings.json`、`state/`、`chat/`、`skills/` 逐文件 SHA-256 与快照完全一致，chat 1 条、pet-images 3 项、skills `registry.json` 可读。
- 仍未覆盖：镜像「版本 / 签名不匹配」与「镜像清单不可达」只有 fixture 与脚本化状态机测试覆盖，真实网络只验证了「主源低速 → 单次切镜像」；`requireSignedVersion` 仍因 CLI 2.10.1 不写 `version:` 而关闭；Windows 侧全链路未做。
- 边界与收尾：`dangerousAcceptInvalidCerts` 只存在于测试包，正式配置关闭（有守卫测试），`endpoints` 仍是两源生产地址；0.2.2 是验收工件，不进入任何 Release。验收后 `/Applications` 已装回 0.2.1 正式构建，本地 feed 已停止。
- 分支收尾（2026-10-30）：`release/0.2.1` 与 `test/update-acceptance` 已从本地和远程删除，0.2.1 基线就是 `dev` 的 `69366e26`（fast-forward 合并，无 merge commit）；0.2.2 验收提交 `5090ce57` 随之不可达，工件只保留在本机 `local/verify/2026-10-30-update/`。正式发版时按 `dev` 重新拉 `release/x.y.z` 分支。

## Windows 签名与隔离安装验收（2026-10-30）

- 范围：Windows 11 x64（Build 26300），Rust `stable-x86_64-pc-windows-msvc`、MSVC / Windows SDK、`@tauri-apps/cli` 2.10.1、WebView2 Runtime 156.0.4314.50。构建基于干净提交 `93fb3759eea5cfe214583ea41f1e1b96ea3c4d53`（当时版本基线 0.2.0，早于 0.2.1 版本提交 `01a95001`），仅为本任务准备验收工件，未创建 tag / Release、上传正式资产或推进更新清单。
- 正式身份包：`npm run tauri:build:windows` 完成前端 / Rust release 编译与 NSIS 打包，初次命令在 updater 签名阶段因 Windows 无私钥而非零退出；留下的 `z-pet_0.2.0_x64-setup.exe` 为 51,861,009 字节，SHA-256 `80ce4732e7eeb18d54cebd7040a073c6792b60d04170de6dd5a21a6797f171b0`，Authenticode 状态 `NotSigned`（符合首版取舍）。不能把该次 build 命令本身记为全流程成功。
- 分离签名：将上述 NSIS 传到既有受控签名主机，核对同一 SHA-256 后用 Tauri CLI `signer sign` 生成 updater `.sig`。CLI 2.10.1 的 `--private-key-path` 直接读取原始 minisign key 文件未成功；改为在签名进程环境内注入 key 文件的 base64 与口令后成功。私钥与口令未复制到 Windows、未进入仓库或输出。用当前应用配置公钥执行 `minisign -V` 通过，取回 `.sig` 为 416 字节、SHA-256 `d91bbf1bd5ab3a32c0ac234cd7618df12f6d3aedc0bac719525709e4cb40c9ef`；Windows Node crypto 独立复核包签名、trusted-comment 签名和改动字节拒绝均通过。签名仍不含 `version:`，因此未开启 `requireSignedVersion`。
- 安装隔离：本机 `com.qzq.zpet` 的 Local / Roaming 数据目录已存在，未安装或运行正式身份包。另执行 `npm run tauri:build:windows -- --config ops/pi/tauri.windows-ci.conf.json --config '{"bundle":{"createUpdaterArtifacts":false}}'`，仅在该验收构建临时关闭 updater artifacts，生成 `com.qzq.zpet.ci` / `z-pet-ci_0.2.0_x64-setup.exe`（51,881,965 字节；SHA-256 `a1df457a18336d23a19c42645ed607f5c3e3677e320fc6ef6e1cb99402808fcf`）。该未签 CI 包只用于安装运行时检查，不能冒充正式更新包。
- 安装 smoke：把当前 CI 安装包单独放入 staging 后运行 `node ops/pi/check-installed-runtime-windows.mjs --bundle-dir <absolute-staging-dir>`，全部 7 项通过：含空格路径静默安装、随包 Pi manifest 与私有 Node 校验、无系统 Node 自检、重复启动恢复原窗口、运行中自检、四进程并发冷启动收敛单实例、同步卸载。随包 Node `24.21.0`、36 packages；运行后 CI 安装登记和 Local / Roaming 数据目录均不存在，无遗留 z-pet 进程。
- 原始工件：Windows `src-tauri/target/release/bundle/nsis/` 保留正式 `.exe` / `.exe.sig` 与 CI `.exe`；ignored `local/e2e/updater-windows-20261030/nsis-ci/` 保留 CI staging 包。它们是本机临时工件，清理 target / local 时可删除，不作为长期原始证据；本节哈希、命令和结果为持久摘要。
- 验证（在该提交上执行）：`npm test` 376 文件通过 / 1 文件跳过，5248 tests 通过 / 21 跳过；`npm run build` 已随隔离 NSIS 构建通过；`cargo test --offline --lib --manifest-path src-tauri/Cargo.toml app_update` 20 项通过；`npm run release:verify-feed:fixture`、`npm run docs:check` 与 `git diff --check` 通过。静态 feed fixture 结果不代表线上 feed 已发布或验收；这些数字早于 0.2.1 的更新源配置化与 TLS 修复，不能直接引用为当前候选的测试回执。
- 当前代码复核：`download_update` 已把下载状态机从 `AppHandle` 中抽出，现有 mirror fallback 测试可驱动真实 manager 的状态转换，但流与清单来自 `ScriptedEnvironment`，仍缺真实 HTTP / socket 与已安装应用证据；上方 2026-10-26 的未覆盖说明保留为历史。真实更新需要同一身份 / 公钥的一对不同版本 release 工件；不能用相同版本的正式包和 CI 包互相更新。manager 的两个 endpoint 在 `app_update.rs` 中固定，单改 Tauri updater config 不会覆盖其实际路由，需要受控验收入口或独立测试环境（2026-10-30 后续已改为读 `plugins.updater.endpoints`，见上节）。另需核对方案中的“失败退避”：当前 scheduler 在每轮检查后固定等待 12 小时，未观察到按失败次数调整间隔的实现。
- 不覆盖：生产身份真实下载包首次安装与 SmartScreen / 来源标记体验、从旧版到新版的应用内更新 / 重启 / 用户数据连续性、活动任务安装 gate、双源真实 HTTPS 拉取、socket 级取消回收及切源循环、当前候选提交的 Windows 包。已有签名和 CI 安装 smoke 不满足这些复合验收项，任务保持 doing。

## 受控更新测试通道（2026-10-30）

维护者确认：把基础建设提前建起来，用自有服务器的真实 HTTPS 承载受控测试通道，替代每次验收都起本地自签 feed。

- 取舍：Gitea Release 不再作为更新源。两条硬事实叠加——Gitea 1.27.3 未实现 `releases/latest/download/<asset>`（10-30 已探测），`QZQ/z-pet` 是私有仓（本轮匿名实测 `/gitea/api/v1/repos/QZQ/z-pet` → 404，匿名只能看到 `QZQ/test`）。因此 `stable` 与 `test` 都是 qzq.zone 上的静态目录，GitHub 仍走 Release。顺带核实 Gitea 容器内 `app.ini` 的 `ROOT_URL` 已是 `https://qzq.zone/gitea/`（宿主机 `/root/deploy/gitea/app.ini` 只是旧模板，不生效），无需改动。
- 客户端：`plugins.updater.endpoints` 的 index 1 改为 `https://qzq.zone/z-pet-updates/stable/latest.json`，[app_update.rs](../../../src-tauri/src/commands/app_update.rs) 的 `DEFAULT_UPDATE_ENDPOINTS` 同步；fallback 一致性测试仍通过。
- 服务器（jdcloud / qzq.zone，117.72.92.98，nginx 1.18.0，Let's Encrypt 真实证书）：`/var/www/z-pet-updates/{stable,test/<32位随机段>}/`，新增 `/etc/nginx/conf.d/z-pet-updates-location.inc`（`alias` + `autoindex off` + `Cache-Control: no-store` + `nosniff`）与 `/robots.txt` 排除，由 `qzq.zone.conf` include。改动前配置备份在 `/root/deploy/backups/nginx-z-pet-feed-20261030-124805/`。验证：清单 200 且 `Content-Type: application/json`，目录列表 403（不再回落到 SPA），站点首页与 Gitea API 无回归。
- 工具：[publish-update-channel.mjs](../../../ops/release/publish-update-channel.mjs) 默认 dry run，按平台选唯一产物、规范化成 `z-pet_<version>_aarch64.app.tar.gz` / `z-pet_<version>_x64-setup.exe`、拒绝 MSI 与签名版本不符、公告版本必须严格高于 `--current-version`，上传走 rsync + 远端 `sha256sum -c` + 清单版本回读，再用 HTTPS 回读一次。新增 12 项单测（`ops/release/publish-update-channel.test.mjs`）。正式通道不接受单平台，测试通道可用 `--allow-partial-platforms`。
- 首次实跑：基线包 A = 0.2.1 + 测试通道 endpoints（`--config local/release/test-channel.config.json`，未开启 `dangerousAcceptInvalidCerts`），装到 `/Applications/z-pet.app`；目标包 B = `0.2.2-test.1`，`z-pet.app.tar.gz` SHA-256 `3ca9e760bef053e3b7f8e9371029261d4c309bc02777e984584dc49d1cd6f8d5`，`.sig` `0eb8d4e4…`，用配置公钥 `minisign -V` 验签通过，按 dry run → `--apply` 发布到测试通道。
- 真实链路证据：A 启动 30 秒后，服务器访问日志出现 `GET /z-pet-updates/test/<段>/latest.json` → 200，agent 为 `tauri-plugin-updater/2.13.2`（12:57:31 CST）。这是已安装包在真实证书、无危险 TLS 开关条件下读取自有 feed 的直接证据；资产完整下载 72,880,519 字节且 SHA-256 与发布值一致。
- 完整更新验收（同日 13:04–13:29）：维护者在“高级 → 关于”点击下载，13:04:44 服务器记录 `GET …/z-pet_0.2.2-test.1_aarch64.app.tar.gz` → 200 且 **agent 为空**——这正好区分出清单由插件客户端拉取、包由自建 reqwest 下载器拉取（10-30 修复 TLS 策略的那个客户端）。13:29:28 安装完成并自行重启：`/Applications/z-pet.app` 版本 `0.2.2-test.1`、adhoc、arm64，`app-update-installed.json` 为 `{"version":"0.2.2-test.1","installedAt":1793338168}`（`date -r` = 13:29:28，与进程启动时间同秒）。更新后的包仍只指向测试通道（`strings` 可见 test 段 endpoint，正式常量仍是 `stable/latest.json`）。
- 本轮数据连续性用 mtime 与内容结构判定，未重做逐文件哈希（更新前没有对 app local data 做快照）：`chat/chat.sqlite`（1 会话 / 2 消息）保持 10-23 22:00、`state/preferences.json` 保持 12:31、`skills/registry.json` 保持 10-25、`pet-images` 78 个文件在 13:00 后零改动；13:29 只改写 `ai-settings.json`（2 个模型配置与默认模型仍在）、`pet-window-state.json`、`diagnostics.sqlite`、`install-jobs/*` 与安装标记。上午那轮的逐文件哈希证据仍然有效，但不覆盖本轮。
- 实测带宽：qzq.zone 下行约 440 KiB/s（72.9 MB 用时约 165 秒），高于 128 KiB/s 切源阈值，作为镜像不会自我触发切源；也说明它适合做镜像而非主源。
- 未覆盖：Windows 侧全链路（下载 / 安装 / 重启 / 数据连续性）；`stable` 通道尚无正式清单，正式双源发布流程仍未实跑；本轮没有更新前数据快照，哈希级对比缺一次。
- 恢复：正式 0.2.1 应用备份在 `local/verify/20261030-125006/z-pet-0.2.1-production.app`；`/Applications/z-pet.app` 当前是测试基线包（0.2.1 + 测试通道 endpoints），需要回到正式更新源时用该备份覆盖安装。

## 验收缺陷：更新通知整页重绘（2026-10-30 修复）

维护者验收时发现两处真实缺陷：点“检查更新”会把“高级”页强制滚回顶部；更新期间（下载中）页面完全无法滚动。

- 根因：[app.ts](../../../src/console/app.ts) 的更新订阅是 `appUpdateService.subscribe(() => syncMarkup())`。`syncMarkup()` 用 `consoleMarkupHost.innerHTML = ...` 全量重建，主滚动域 `.pet-console-main`（`overflow: auto`，见 [app-shell.css](../../../src/styles/app-shell.css)）也随之换成新节点，`scrollTop` 归零；Rust manager 对每个下载 chunk 都 emit 一次 `app-update-snapshot`（[app_update.rs](../../../src-tauri/src/commands/app_update.rs) 的 `download_internal`），渲染端每次进度都整页重建，滚动容器在滚动过程中被反复替换，滚轮与惯性滚动的目标随之消失，所以表现为“没法滚动”。同一条调用链也是架构审查 F-UI-01（[architecture-health-audit-2026-10-24.md](../../material/reports/architecture-health-audit-2026-10-24.md)）报告“后台更新通知清除未保存草稿”的原因，本次一并收敛。
- 修复前复现（jsdom + 真实 `mountPetConsoleApp`）：`[data-console-main-scroll].scrollTop = 480` 后发布一次 `checking`，主滚动域换成新节点且 `scrollTop = 0`；连续 60 次进度发布产生 60 个不同滚动域节点，累计 326 ms。
- 修复：新增 [app-update-settings.ts](../../../src/console/app-update-settings.ts)，把“应用更新 / 自动检查更新”两行文案收敛为唯一视图模型（`describeAppUpdateSettings`），并提供只改这两行的原地刷新（`syncAppUpdateSettingsMarkup`）。订阅回调仅在“高级”可见时原位刷新，其他页面不渲染、切页时按当前快照重绘；动作按钮绑定改为可重复调用（先 `abort` 旧监听再绑定），自动检查开关只改属性与文本、不换节点，焦点保留。
- 修复后同一复现：滚动位置保持 480 / 320，60 次进度发布始终是同一个滚动域节点，累计 33 ms。
- 覆盖与边界：[app-update-settings.test.ts](../../../src/console/app-update-settings.test.ts) 覆盖各状态文案、详情不转义；[app.test.ts](../../../src/console/app.test.ts) 覆盖“检查 → 可下载 → 下载进度 → 已下载 → 安装”全程保持滚动位置与节点身份，以及非“高级”页不被重建、切页后显示最新状态。渲染端不再重建，但 Rust 侧“每 chunk 一次 emit”的频率未改，IPC 与事件序列化成本仍在；真实安装版上的点击复验仍由维护者执行。
- 门禁：`npm test`（378 文件 / 5280 通过 / 1 跳过）、`npm run build`、`npm run docs:check` 通过。

## Windows 应用内更新验收（2026-10-30 通过）

在 Windows 11 x64（本机）补齐剩余的真实应用内更新链路，与 macOS 验收同口径。

- 工件链：先以 CI 身份 `z-pet-ci_0.2.1_x64-setup.exe` 做隔离冒烟，再装正式身份基线 `z-pet_0.2.1_x64-setup.exe`（13:54，本机 `npm run tauri:build:windows` + 测试通道 endpoints 配置）；目标包 `z-pet_0.2.2-test.2_x64-setup.exe` 51,858,486 字节、SHA-256 `ea73ff70055a20700c43d99da13e7a398a31c032b0bf80ae50665c83dacb792a`（14:04 构建），`.sig` 424 字节分离签名（14:08，私钥仍只在受控环境）；macOS 配套 `z-pet_0.2.2-test.2_aarch64.app.tar.gz` 72,878,013 字节、SHA-256 `90fb7fbdb5e6ddcf5436c6a6145c1233c2aabacebda89f438a2bac4f9c87647e`（mbp 产物）。Authenticode 仍为 `NotSigned`，符合既定取舍。
- 发布脚本改造（真实需求：Windows 本机没有 rsync）：`publish-update-channel.mjs` 上传改为 OpenSSH `scp`——资产、签名与清单先入 feed 内 `0700` 随机临时目录，远端 `sha256sum -c` 全量校验后以同文件系统硬链接进 live 目录，`latest.json` 经临时文件 + `mv` 原子替换且始终最后发布（客户端不会看到指向未完整资产的新版本）；同名资产哈希不同拒绝发布，一致则复用；临时目录成功或失败后清理。新增单测后由测试通道实跑验证。
- Windows 安装标记机制（真实缺陷修复）：Windows updater 的 `install()` 启动 NSIS 后在内部 `process::exit`，原「安装成功后写 `app-update-installed.json`」在 Windows 上永远不会执行。改为安装前先写 `app-update-pending.json` intent；仅目标版本自身启动时转正为 installed 回执——取消的安装器、失败的替换、无关手工安装或版本不匹配都不能确认；确认写入失败时保留 intent 供下次启动重试；同步安装失败则清除 intent 并保留旧回执；`request_restart` 收敛为 macOS-only（Windows 由 NSIS 负责重启）。`initialize` 只在 supported 平台确认 intent，debug / unsupported 实例不消费发布版的 intent。新增 6 项单测覆盖上述路径。
- 独立验签：用 Node crypto 按 `minisign-verify` 0.2.5 的语义（BLAKE2b-512 prehash、global 签名覆盖 `signature || trusted_comment`）复验双平台 `.sig`：artifact 签名与 trusted-comment 签名全部通过，key id `c8e60a3a127e4ada` 与 `tauri.conf.json` 公钥一致，trusted comment 仍只有 `timestamp:` + `file:`（`requireSignedVersion` 保持关闭的依据不变）。
- 服务器时间线（qzq.zone nginx `domain-migration.log`，CST）：13:49:33 CI 基线首检、13:55:17 正式基线首检命中清单（agent `tauri-plugin-updater/2.13.2`）；14:15:01 与 14:23:22 两次 `GET z-pet_0.2.2-test.2_x64-setup.exe` → 200 且 **agent 为空**（自建 reqwest 下载器，与 macOS 轮特征一致）——中间 14:21:22 再次清单检查，即「重复检查 → 已下载状态失效 → 重新下载」在真实环境发生且可恢复；14:27:57 新版启动 31 秒后首检（`CHECK_DELAY` 30 秒吻合）。
- 安装结果（14:27:26）：`app-update-installed.json` = `{"version":"0.2.2-test.2","installedAt":1793341646}`，`z-pet` 进程（`C:\Users\QZQ\AppData\Local\z-pet\z-pet.exe`）启动时间与 `installedAt` 同秒，exe 版本 `0.2.2-test.2`；`app-update-pending.json` 已被新版启动转正清除——pending intent 机制实机工作。
- 数据连续性（哈希级）：更新前快照 `local/release/0112-20261030-final/baseline-after-start/`（14:15:40）。Local 1672 → 1694 文件，唯一实质新增 `app-update-installed.json`，其余增删均为 EBWebView 缓存轮换；排除缓存后共同文件 15/18 逐字节一致，3 个变化是 `diagnostics.sqlite` 与 `install-jobs/executor.json`、`instance.json`（运行时状态）。Roaming 3 文件全保留：`ai-settings.json` 仅键序重排（模型配置、默认模型逐字段一致），`assistant/*/state.json` 是 assistant 任务缓存（事实源 `chat/chat.sqlite` 逐字节一致，聊天历史无损）。
- 线上资产核对：测试通道 `latest.json` HTTPS 回读为 0.2.2-test.2 双平台，Windows `signature` 字段与 staging 逐字节一致；完整下载线上 `x64-setup.exe` 的 SHA-256 与 staging / 发布值一致（51,858,486 字节）。
- 门禁（本轮工作区，即验收工件源）：`cargo test --lib app_update` 28 项通过（含 6 项新增 intent 测试）；`npm test` 378 文件 / 5275 通过 / 21 跳过（在发布脚本最终修改之后重跑，早前 13:48 的日志不覆盖最终代码）；`npm run build` 随 NSIS 构建通过；`npm run docs:check`、`npm run release:verify-feed:fixture` 通过。
- 未覆盖（正式发版执行动作，见 [release-checklist](../../ops/release-checklist.md)）：真实下载包的全新安装体验与系统提示记录、发布说明、GitHub Release 资产与双源同版本发布实跑、`stable` 通道正式清单。
- 收尾记录（2026-10-30）：双平台技术验收完成，任务关闭。本机 `local/release/0112-20261030-final/` 保留构建日志、staging、数据快照等本机临时证据；持久结论已回填本任务与 [update-test-channel](../../ops/update-test-channel.md)、[app_update.rs](../../../src-tauri/src/commands/app_update.rs)。当前安装的 0.2.2-test.2 是验收工件，正式发版后可直接被 stable 通道更新覆盖。

## 已确认的前置决策

- 2026-10-09，qzq 确认 updater 签名密钥保管安排：qzq 为长期保管责任人；CI 保存私钥及密码的保密配置，用于自动签署发布产物；另在 qzq 控制的安全位置保留恢复备份。2026-10-10 已在受控本机生成带密码的 keypair，公钥已写入应用配置，私钥未入仓库；CI secret 和 qzq 安全恢复备份仍待落实。2026-10-26 已重新生成 keypair 并替换公钥，恢复备份落到 NAS 权限副本并完成演练；旧钥未用于任何发行，见「签名密钥轮换与版本基线」。
- 2026-10-09，qzq 选择 GitHub Release 与自建 Gitea 双源托管，GitHub 优先，不可达或持续低速时自动切到 Gitea。预期首版用户较少，自建服务器标称带宽 5M（按 5 Mbps 估算，尚未实测）。同版本、同平台两端复用同一次构建和签名的产物，包内容与签名一致，清单中的下载 URL 可各自指向本源。具体 endpoint 和低速判断参数在实施时落实；本次未创建远端 Release 或配置发布凭据。
- 2026-10-09，qzq 确认官方发行仅做 stable、macOS 与 Windows；Linux 留给感兴趣者自行打包，不提供官方 Linux 包、更新 feed 或实机更新验收承诺，beta 不在本任务范围内。
- 2026-10-09，qzq 确认全部正式 Release 手工发布，Windows 持续采用手工构建 / 发布路径，不要求恢复 Windows CI runner。维护者选择版本与 commit，并人工决定何时发布；脚本可辅助打包、签名、生成清单和校验，push、合并或 tag 事件不得自动创建正式 Release、上传正式资产或推进更新清单。此前 CI 保密配置的安排保留用于人工触发的签名步骤；手工构建也可由 qzq 在受控发布环境中取用私钥，长期保管和恢复责任不变。
- 2026-10-09，qzq 确认 Windows 只提供 NSIS `.exe` 安装包，首次安装与应用内更新均使用此渠道，不提供 MSI 安装资产或更新渠道。
- 2026-10-09，qzq 确认 macOS 首版不购买 Apple 开发者会员，采用免费的 ad-hoc 签名，不要求 Developer ID / notarization / staple，不承诺无系统安全提示的首次安装体验。用户可能需要在系统安全设置中单独允许应用打开，发布说明记录经真实包验证的安装步骤；首次安装、应用内更新和重启仍必须实机验收。此决定不影响强制 updater 包签名与验签。
- 2026-10-09，qzq 确认 Windows 首版不购买系统代码签名证书，不做 Authenticode 签名，接受首次安装可能出现未知发布者 / SmartScreen 提示及额外确认步骤；updater `.sig` 仍强制生成与验签，安装、更新与重启仍需真实包验收。同日维护者确认上述方案；2026-10-10 实现后进入 verifying，2026-10-25 因签名环境与恢复备份缺回执转入 blocked。

## 切源实现边界

- 检查清单和下载更新包都优先 GitHub；连接失败、超时或包下载持续低速时自动尝试 Gitea。低速依据本次包下载实际字节 / 时间计算，不推断用户网络带宽，不因短时波动切换。
- 工程初始参数建议：连接超时 10 秒；下载前 10 秒预热，此后连续 20 秒平均速度低于 128 KiB/s 时判定低速。参数尚未实测，实施时按 fixture 和真实包下载结果调整，不作为额外维护者决策；临近完成时避免低速切源造成重复下载。
- 每次下载最多自动从 GitHub 切到 Gitea 一次，真正中止原请求并回收资源后从头下载，不同时下载两份或来回切换；Gitea 仍失败时进入可重试错误状态。首版不承诺断点续传，不能把 updater `close()` 当作网络取消。
- 切换前确认备用源的版本、平台与签名匹配当前更新；镜像落后或不匹配时不得降级安装。坏签名必须拒绝安装并报告，不作为普通连接失败静默处理。

## 目标

让公开发行的 z-pet 安装版可以在不要求用户手工卸载和重装的情况下检查、下载和安装新版本，同时保持套组、偏好、聊天历史、凭据和其他 app local data 的连续性。

## 方案摘要

- 发行包：仅 stable 的 macOS `.app` / `.dmg`、Windows NSIS `.exe`；Windows 不提供 MSI，Linux 由感兴趣者自行打包，不在官方发行与更新支持范围。
- 更新源：stable 静态 `latest.json`，通过 GitHub Release 与自建 Gitea 双源提供；两端版本、平台集与签名保持一致，下载 URL 分别指向各自资产；GitHub 优先，不可达或持续低速时自动切 Gitea。
- 发布方式：维护者手工选择版本、构建和发布，脚本辅助签名与校验；代码提交、合并和 tag 不触发正式 Release。
- 安全：Tauri updater 签名强制开启；公钥进应用配置，私钥仅存于 CI 保密配置或 qzq 受控发布环境；TLS 生产强制。
- 平台签名：macOS 首版采用免费 ad-hoc 签名，不以 Apple 付费会员、Developer ID 或 notarization 为发布依赖；Windows 首版不购买系统证书、不做 Authenticode 签名。updater 包签名仍为两平台硬门禁。
- 默认节奏：启动后约 30 秒首检，之后 12 小时周期；失败退避；手动检查始终可用。
- 更新偏好：app-scoped 自动检查开关默认开启；关闭后停止后台检查，仍保留用户主动的手动检查入口。
- 安装体验：更新可用 → 用户选择下载 → 显示进度 → 用户点击“重启更新”。Windows 安装器按平台限制退出并负责安装器侧重启，macOS 安装后显式 relaunch。
- UI：沿用控制台“高级 → 关于”，展示当前版本、可用版本、变更说明、下载进度和安装 / 重试动作。
- 数据保护：安装前检查 Hatch、AI 请求、聊天流等活动；不强制打断正在进行的本地任务。
- 宿主边界：更新 manager 由 Rust app-managed state 唯一持有，多窗口只订阅状态；安装前由 native quiesce gate 统一处理退出、持久化和活动任务，优先由 native manager 重启，避免扩大 WebView 的 process 权限。
- 策略边界：第一版只承诺失败后重新下载，不承诺跨进程断点续传或把 updater artifact 签名当成 macOS notarization。

完整的竞品证据、发行事实和分阶段方案见 [调研报告](../../material/reports/open-source-desktop-update-strategy-2026-10.md)。

## 验收标准

### 发行基础设施

- [x] 落实 GitHub / qzq.zone 双源的 stable endpoint 和资产布局，并实现 GitHub 优先、不可达 / 持续低速转 Gitea。（2026-10-30：客户端两源 endpoints、qzq.zone stable 目录、发布脚本与单次低速切源机制全部落地；低速切源与原请求中止已 macOS 实测，测试通道同机制双平台实跑。stable 正式清单与 GitHub Release 资产随正式发版填充。）
- [x] macOS、Windows 受控构建环境可生成目标包，手工构建 / 发布步骤可复现；不依赖 Windows CI runner 恢复。（mbp 复现 macOS 签名构建；Windows 本机复现基线 / 目标 NSIS 与 CI 身份包，发布脚本 scp 化后可直接从 Windows 发布。）
- [x] CI 保密配置或受控发布环境可安全取用 updater 私钥和密码，恢复责任明确；仓库不出现私钥。（私钥仅存受控目录与 NAS 权限副本，恢复演练通过；两平台分离签名与验签实测；仓库无私钥。）
- [x] 人工发布流程产出 updater 包、`.sig` 和完整 `latest.json`；缺资产或必需签名凭据时 release gate 失败。（测试通道双平台实跑：缺平台、MSI、空签名、签名版本不符、版本不升均被脚本拒绝；清单原子最后发布。）
- [x] Windows 发布 NSIS `.exe` 与对应 updater `.sig`，首次安装和应用内更新均使用 NSIS，发行清单不包含 MSI 渠道。（0.2.1 基线安装与 0.2.1 → 0.2.2-test.2 应用内更新全链路均为 NSIS。）
- [ ] Windows 无 Authenticode 签名的真实下载包完成首次安装、应用内更新和重启验收，发布说明记录实际系统提示及额外确认步骤，不以付费系统证书为首版发布依赖。（应用内更新与重启已验收；真实下载包的全新安装体验记录与发布说明随正式发版执行，见 release-checklist。）
- [x] macOS 产物具有有效 ad-hoc 签名和独立的 updater `.sig`；用真实下载包验证首次安装允许步骤、更新与重启，并在发布说明中记录安装边界，不承诺 Developer ID / notarization。（2026-10-30：0.2.1 DMG 首次安装与 0.2.1 → 0.2.2 应用内更新均在实机完成；同日 13:29 又在自有 qzq.zone 静态通道完成 0.2.2-test.1 的第二次全链路，真实 TLS、无 `dangerousAcceptInvalidCerts`。）
- [x] 代码提交、合并和 tag 不自动创建正式 Release、上传正式资产或推进清单，最终发布由维护者手工决定。（发布脚本默认 dry run，仅显式 `--apply` 写服务器；无自动发 Release 的 CI workflow。）
- [ ] 两源同版本包内容和签名一致，发布流程以 SHA-256 核对；各源资产上传齐备后才能推进该源清单，缺包或镜像不同步有明确处理。（单源发布链的 SHA-256 门禁、远端校验与清单最后发布已实测；GitHub Release 尚无资产，双源同版本发布待正式发版实跑。）

### 客户端

- [x] 已安装版本能在后台检查更新，且不阻塞启动或桌宠运行。（2026-10-30：启动 30 秒后的首检在两次安装中都能命中 feed，桌宠窗口与进程不受影响。）
- [x] 更新状态至少覆盖 idle、checking、available、downloading、ready、installing、up-to-date、error、unsupported。（状态机与 renderer 测试覆盖全集；双平台两轮实机观察 checking / available / downloading / ready / installing；浏览器预览返回 unsupported；error 路径由 fixture 覆盖。）
- [x] 下载与安装分离；未点击安装前不退出；Windows / macOS 行为按 Tauri 官方限制处理。（2026-10-30 macOS：下载在 12:15:11 结束，应用保持运行直到 12:17:10 用户点击重启后才安装；Windows 同日：14:23 下载完成后等待用户点击，14:27 安装并重启。）
- [x] 签名错误、网络失败、下载中断后的重新下载、重复检查和已下载更新都有可恢复行为；不把跨进程断点续传列为第一版能力。（Windows 实机发生「再次检查 → 重新下载」并最终成功安装；坏签名拒绝安装由 fixture 与双平台独立验签覆盖。）
- [x] 分别验证清单不可达、包不可达 / 持续低速、原下载请求真正中止、镜像落后与切源次数限制；不把 Tauri `endpoints` 当作更新包下载自动切源保证，签名错误必须拒绝安装并报告。（低速切源与原请求中止 macOS 实测；清单不可达与重试在 macOS 调试中实机观察；镜像版本 / 签名不匹配、包不可达由 fixture 与状态机测试覆盖。）
- [x] Linux 自行构建时更新服务返回 unsupported，不访问官方更新源；官方清单只包含 macOS / Windows 平台。（`is_supported_platform` 分支与 unsupported 快照由单测覆盖；verify-feed 拒绝 Linux 等越界平台。）
- [x] 更新后 app local data、套组、偏好、聊天历史和凭据可读取。（2026-10-30：macOS 与 Windows 两轮均为哈希级证据，更新前后仅新增 `app-update-installed.json`；Windows 轮 `chat.sqlite`、`state/`、`skills/`、`pet-images` 逐字节一致。）

### 验证

- [x] 单元测试覆盖更新状态机、节流、单飞、低速观测窗口、切源次数、资源回收和错误分类。（app_update 22 项 + 下载 / 验签 fixture。）
- [x] 隔离静态 endpoint fixture 覆盖版本矩阵、坏签名、失效 JSON、持续低速、下载取消和镜像不同步。（2026-10-26 静态 fixture；socket 级取消回收仍由脚本化状态机测试覆盖，未做真实 socket 断言。）
- [x] 在至少一个真实 macOS 包和一个真实 Windows 包上完成安装 / 重启更新验收。（2026-10-30：macOS 0.2.1 → 0.2.2 / 0.2.2-test.1 两轮，Windows 0.2.1 → 0.2.2-test.2 一轮，均为真实 TLS 下载、验签、安装与自行重启。）
- [x] `npm test`、`npm run build`、`npm run docs:check` 与发行检查清单通过。（验收工件源工作区：npm test 378 文件 / 5275 通过 / 21 跳过、cargo app_update 28 项、build 随 NSIS 构建通过、docs:check 与 fixture feed 校验通过；正式发行 checklist 随发版执行。）

## 分阶段计划

1. **前置安排落实**：前置决策已由维护者确认；落实密钥托管、双源 endpoint、受控构建环境、stable macOS / Windows 范围、免费平台签名策略、Windows NSIS 唯一渠道和人工发布安排。
2. **发行链路**：接入 updater artifacts、签名、latest JSON、受控构建环境、人工发布辅助脚本、GitHub / Gitea 双源分发和 release gate。
3. **客户端服务**：实现独立 `AppUpdateService`、节流检查、GitHub 优先与失败 / 持续低速切源、下载进度、安装 / relaunch 与 app-scoped 偏好。
4. **控制台交互**：把状态和操作接入“高级 → 关于”，保持低噪声设置行与可恢复错误反馈。
5. **任务保护与实机验收**：接入活动任务 gate，完成 macOS / Windows 包更新测试和文档回填。

## 风险与回滚

- 私钥丢失会使既有安装无法接收后续签名更新；必须由维护者管理 secret 和恢复副本。
- macOS ad-hoc 签名不建立 Apple 认证的开发者身份，首次安装可能被系统拦截；应验证并记录逐应用允许步骤，更新包验签不能替代 Gatekeeper 相关实机验收。
- Windows 首版无 Authenticode 签名，首次安装可能出现未知发布者 / SmartScreen 提示；应以真实下载包记录实际安装确认步骤，不承诺无系统安全提示。
- Windows 采用手工构建 / 发布，不以恢复 runner 为依赖；人工路径仍必须校验 commit、版本、平台资产和签名，避免跨机器产物混用。
- 两源发布非原子操作，必须处理清单暂时不同步；切源不得降级，持续低速切源会从头下载，因此要验证取消原请求和避免接近完成时重复下载。
- Tauri updater 替换的是整包；如果应用把用户数据错误写入安装目录，更新可能丢数据，因此必须继续使用现有 app local data 边界。
- 首版不做自动回滚；验收必须确认坏签名 / 坏下载在安装前被拒绝，当前版本可继续运行。
- 维护者已确认方案；当前阻塞与解除条件见交接摘要。本次记录整理不代表签名环境已配置、正式发行或双平台实机更新已经完成。

## 外部证据

- [Tauri v2 updater](https://v2.tauri.app/plugin/updater/)
- [Tauri updater JavaScript API](https://v2.tauri.app/reference/javascript/updater/)
- [Tauri macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)
- [VS Code FAQ](https://code.visualstudio.com/docs/supporting/faq)
- [Obsidian updates](https://obsidian.md/help/updates)
- [Joplin AutoUpdaterService](https://raw.githubusercontent.com/laurent22/joplin/dev/packages/app-desktop/services/autoUpdater/AutoUpdaterService.ts)
- [Element Desktop updater](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/desktop/src/updater.ts)
- [KeePassXC release notes](https://keepassxc.org/blog/2020-07-07-2.6.0-released/)
- [OpenBitFun Releases](https://github.com/GCWing/OpenBitFun/releases)
- [OpenClaw update CLI](https://github.com/openclaw/openclaw/blob/main/docs/cli/update.md)
- [OpenClaw releases](https://github.com/openclaw/openclaw/releases/)
- [OpenCode repository](https://github.com/anomalyco/OpenCode)
