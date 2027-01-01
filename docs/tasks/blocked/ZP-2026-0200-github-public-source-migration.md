ID: ZP-2026-0200
Kind: ops
Title: GitHub 源码公开与托管迁移
Owner: qzq
Created: 2026-12-06
Updated: 2026-12-31
Review-After: 2027-01-31
Scope: source-hosting
Source: 维护者提出在 0.3.0 正式安装包发布后准备迁移

# GitHub 源码公开与托管迁移

## 当前交接摘要

GitHub 源码已公开，原私有 Gitea 源码仓已归档。日常维护推送 `dev`，合入 `main` 通过 PR。2026-12-08 已通过双平台公开克隆构建和 Rust 随包通知复验。Windows 插件通知注明了上游预编译 DLL 的依赖溯源范围。2026-12-09 Windows 安装和更新的 VC++ 条款同意流程通过隔离验收。

2026-12-31 转入 `blocked`。剩余验收依赖其他 GitHub 账号从 fork 向 `main` 或 `dev` 提交 PR，以取得审批与 `Linux checks` 的实际运行记录。工作流配置已于 2026-12-09 复核。到复查日检查是否已有外部 fork PR，具体解除条件见 [fork PR 隔离复核](#2026-12-09-fork-pr-隔离复核)。双源发行由 [ZP-2026-0166](../deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md) 跟踪，当前搁置。

## 2026-12-06 基线与证据

- 迁移前 Gitea 的 `main` 和 `dev` 均为 `20fbc9ef4001f3b382751e95f5828376111e7a28`。最终 GitHub `main` 为 `8f9e2aef4f44a80f0eddceb73f57bad913fb4032`，`dev` 为 `269fcbd8c53a3e37a66625da9145efd9f39db4eb`。已迁移原有两个发布 tag。候选发版分支和 Gitea PR 内部 refs 未公开。
- `v0.3.0` 注释 tag 对象为 `cff9353ba22b4c509bb0e604ad56fad2a3ecebce`，指向同一基线。两个平台的 OSS 安装包匿名可读，资产元数据记录同一源码提交。`v0.2.4` 注释 tag 对象为 `cb92af6615f5c83b01cc113331dbbadbe68bce5e`，指向 `f52787070bf06851391f21f4ae791324992916d3`，OSS 发行索引中登记的旧资产构建提交为 `f260d50e`。
- 维护者确认将 stable 从 0.2.4 推进至 0.3.0。发布工具复用已上传的五个 OSS 资产，更新下载索引和 stable 清单。公网回读的清单 SHA-256 为 `8bef05ebcdcee081ac7c523c4afddee188c5e02f2db2c8d2482987a7d174aeec`，两个平台的公开更新包摘要和签名均通过复核，清单校验对 0.2.4 返回 `update-available`。脱敏执行回执见本机 `local/release/0.3.0-verification/stable-promotion-receipt.json`。
- Gitleaks 8.30.1 对最终公开的 `main`、`dev`、`v0.2.4`、`v0.3.0` 执行普通补丁、逐父合并补丁和提交正文扫描。普通补丁 8 条、合并补丁 34 条命中均来自四个已审阅测试夹具，提交正文 0 条命中。动作日志单独扫描为 0 条命中。未发现 LFS 对象、Git notes 或当前子模块。维护者授权保留原始历史并公开。
- 脱敏扫描清单和输出保存在本机 `local/history-scan/2026-12-06/`。迁移前 GitHub 与迁移后候选分支的增量补丁扫描无凭据命中。
- 在本机浅克隆和 GitHub Actions 托管 runner 均通过 `npm ci`、`npm test`、`npm run build` 和 `npm run docs:check`。本机测试为 6,425 通过、1 跳过。Node.js 锁定归档经校验后构建成功。独立网络扫描发现源码锁文件中 Pi 1.5.2 的 minimatch 依赖存在 npm audit 高危项，修复不属于本迁移改动，后续由维护者排期。
- 核对 0.3.0 macOS DMG 和 updater 包内的 81 份许可与通知，内容逐字节一致。两个平台已有的 11 份受版本控制的项目、素材和原生许可文件与 tag 相符。Windows 已确认 NSIS 3.11 和 `nsis-tauri-utils` 0.5.3，剩余原生依赖、安装器通知和 VC++ 再分发条款仍待逐项核对。第三方美术、应用图标、风铃镇生成和参考图的核对资料见[素材审计](../../material/reports/source-artwork-license-audit-2026-11-30.md)。

## 验收与切换

- 维护者于 2026-12-06 确认已审阅公开内容并授权按原提交与 tag 公开源码。GitHub `main` 和 `dev` 两个迁移 PR 均通过 Linux CI 后合入，主分支和开发分支的推送检查通过。
- GitHub 仓匿名可读，公开克隆到 `main` 成功，两个原始 annotated tag 对象和 peeled commit 与 Gitea 相同。stable 清单的 0.3.0 回执见本机 `local/release/0.3.0-verification/stable-promotion-receipt.json`。
- 切换时，GitHub 的 `main` 和 `dev` 都要求 PR、在最新基线通过 `Linux checks` 和解决讨论。维护者随后确认日常开发直接推送 `dev`，由 GitHub Actions 在推送后运行检查。`main` 的合入规则对管理员生效，审批数为 0。[贡献指南](../../../CONTRIBUTING.md#提交与-pull-request)
- 迁移期间未观察到 Gitea 源码写入。旧 Gitea 源码仓已更新描述、主页和链接并归档，仍保持私有只读。stable feed 与 OSS 发行资产独立保留。

## 2026-12-08 收尾复核

- GitHub 上的 6 个已有 PR 均来自主仓分支。当前工作流使用 `pull_request`、GitHub 托管 Ubuntu 和 `contents: read`，关闭 checkout 凭据持久化和 npm 缓存。仓库启用首次贡献者作业审批。待有外部 fork 提交后，记录审批及 `Linux checks` 实际运行结果。[PR 列表](https://github.com/QZQ-go/z-pet/pulls?q=is%3Apr) · [CI 工作流](../../../.github/workflows/ci.yml)
- 从公开 GitHub 匿名浅克隆 `main` 的 `f116d1eb25af7dc3267e324518133e85df9ea900`。macOS 27.2.1 arm64 使用 Node 24.22.3、npm 11.12.1、Rust 1.94.1，通过 `npm ci`、`npm run build:python`、`npm run tauri:build:macos`。Python 公共归档下载超时后复用通过锁文件 SHA-256 校验的公共归档。通过临时 Tauri 配置关闭 updater 产物生成。应用签名及 DMG 校验通过，随包 Pi 1.5.2 自检成功，随包 Python 3.12.16 可导入 Pillow 13.0.0。DMG SHA-256 为 `7addc69db92aa5cccc2f95da96bd17bd53063fd511532962b1e7e075e6f14949`。
- Windows x64 10.0.26300 从同一公开提交单独浅克隆，使用 Node 24.22.3、npm 11.19.1、Rust 1.100.1（MSVC），通过 `npm ci`、`npm run build:python`、`npm run tauri:build:windows`。同样使用临时配置关闭 updater 产物生成，Python 下载停滞后复用通过锁文件校验的公共归档。生成的 NSIS 安装包 SHA-256 为 `0e0fd6b55e97c8050d24421175e09585e1053dcfebe4ba8a6e4453e1198a85ec`。
- 解包 0.3.0 Windows 正式安装包后，13 份受版本控制的许可与说明与 tag 逐字节一致。四个 NSIS 自带插件与 Tauri 锁定的 NSIS 3.11 归档一致，`nsis_tauri_utils.dll` 匹配锁定的 0.5.3 二进制。在公开克隆构建的基础上应用通知改动并用 `npm run tauri -- bundle --bundles nsis --config <临时配置>` 重打包。解包验证 `licenses/windows-installer/` 下 6 份文件、项目声明和现有原生通知均与仓库文件逐字节一致。复验包 SHA-256 为 `ebca8e9d91bd3afde64052fc6cb610637c13ced7394c2a1014b2861b16ec0d6b`。[安装器通知](../../../src-tauri/windows/dependency-notices/THIRD-PARTY-NOTICES.txt)
- 对上述公开提交复算锁定 Cargo 普通依赖图，macOS 306 项、Windows 301 项，合计 340 项。[应用依赖许可审计](../../material/reports/application-dependency-license-audit-2026-11-30.md#rust-原生依赖与安装器)
- 正式 Windows 安装包中的两个 VC++ DLL 与锁定 CPython 归档和 Microsoft `VC/Redist` 的 x64 原件逐字节一致，Microsoft Authenticode 签名均有效。版本及摘要见[受管 Python 许可来源](../../../ops/authoring/python-licenses/README.md#windows-visual-c-runtime)。
- 维护者确认 z-pet 以个人身份开发和发行，并完成 Visual Studio Community 2022 交互式安装。Windows 构建机的 `vswhere` 实测报告 Community 版本 `17.14.37906.3` 已完整安装、可启动、无需重启。同版本 Build Tools 仍提供已核对的 x64 VC143 REDIST 文件。Community 第 4 条要求下游分发方和用户同意保护随包微软代码的条款。[Community 2022 条款](https://visualstudio.microsoft.com/license-terms/vs2022-ga-community/)

### Rust 随包通知验收

- 应用候选源码基线为 `44bebaea37eddfe923aff52304452909afee8024`。生成器按发行功能解析两端锁定的 Cargo 依赖，收集源包的许可与版权声明，按哈希去重，并记录缺失或不完整原文的固定版本来源。保守范围包含过程宏及部分最终未链接的依赖，macOS 327 项、Windows 318 项，合计 361 个包版本。通知在两端运行 `npm run release:rust-notices -- --check` 均可逐字节复现，SHA-256 为 `8f6018631a928125e266157d3b4693ec2d45210e191f47e04190a278048bc4da`。[应用 Rust 通知](../../../src-tauri/resources/dependency-notices/RUST-THIRD-PARTY-NOTICES.txt)
- 随包资源补充了两端实际 Rust 工具链的标准库版权报告与运行时许可，以及 SQLite、ring、Objective-C 异常处理库的来源。Windows 安装器的 `nsis-tauri-utils` DLL 摘要与上游 0.5.3 发行资产一致。该发行没有保存构建时 `Cargo.lock` 或固定工具链版本，随包说明据发布日的清单和可取得版本收录许可，保留原始链接依赖的溯源限制。[原生二进制通知](../../../src-tauri/resources/dependency-notices/NATIVE-BINARY-NOTICES.txt) · [Windows 插件来源](../../../src-tauri/windows/dependency-notices/nsis-tauri-utils-0.5.3-RUST-PROVENANCE.txt)
- 在 macOS 27.2.1 arm64 / Rust 1.94.1 和 Windows 10.0.26300 x64 / Rust 1.100.1 的隔离构建目录，先执行 `npm run tauri:build -- --no-bundle`，再放入许可文件并用 `npm run tauri -- bundle --bundles app,dmg` 或 `--bundles nsis` 打包。临时 Tauri 配置关闭 updater 产物生成。挂载 DMG、解包 NSIS 后，两端各 20 份依赖通知及 Windows 8 份安装器通知均逐字节核对。DMG SHA-256 为 `e1694e0cb40365c3451a9af3a53d9e9b2b2bb07e068897a1776aef42d099535e`，NSIS 安装包 SHA-256 为 `f3bb986934da9a1d2cbf992fcd670fea60042af42e164adcd3d158ca50bec122`。

## 2026-12-09 Windows VC++ 运行库条款

- NSIS 在载荷包含 VC++ DLL 且当前 Windows 用户尚无该版条款同意记录时，展示微软的简体中文和英文条款。首次 passive 更新同样展示许可页。静默安装若缺少同意记录，以退出码 2 在写入安装前终止。已有同一条款记录时继续安装，回执按 Windows 用户保存在注册表。取消由旧版启动的 passive 更新时，保留原安装并按 updater 参数重启旧版。[安装模板](../../../src-tauri/windows/installer.nsi) · [条款来源](../../../ops/authoring/python-licenses/README.md#windows-visual-c-runtime)
- 在 Windows 10.0.26300 x64 以隔离产品名运行真实 NSIS 安装器，使用测试条款及只记录版本和启动参数的可执行文件。无同意记录的首次静默安装返回 2。首次交互安装已分别跑通取消和接受后的完整安装及卸载。以旧版 0.3.0 安装后，按 Tauri updater 的 `/P /UPDATE /R /ARGS` 参数启动 0.3.1 安装器。取消保留原二进制、注册版本及空同意记录，原版收到相同启动参数并重启。同意后写入版本与条款记录，重启进入 0.3.1。后续 passive 和静默安装复用已记录的同意。另以无 Python DLL 的测试包验证静默安装、卸载和无需同意流程。
- 用包含真实微软条款的隔离安装包核对原生许可页。在 192 DPI（200% 缩放）的 `999 × 717` 窗口中，简体中文标题、说明、条款滚动框和三个按钮完整显示。取消后无安装及同意记录。
- Windows 同一轮隔离验收 13 项断言通过，测试安装及任务已清理。脱敏回执 SHA-256 为 `ccbbf3ebb8d71f60f3ecd8cb180265f17372dda910d11cb23373ce35a83102d5`。本机忽略目录 `local/verify/zp0200-vc/` 中的回执与截图用于本轮复核。
- 以公开克隆构建的应用二进制和实际微软条款重打包 NSIS，测试包 SHA-256 为 `72f97fde1112939b7338221dfdc4e18018f78615b16df24a01e88e07730347ae`。解包后，两个 DLL 的摘要与微软原件一致，条款文件与仓库逐字节一致。测试安装器关闭 updater 签名产物生成，升级验证覆盖真实安装器及 updater 参数，正式签名与 feed 下载沿用发行验收。

## 2026-12-09 fork PR 隔离复核

- fork PR 的静态隔离证据已复核。工作流顶层仅声明 `contents: read`，checkout 关闭凭据持久化，setup-node 关闭包管理器缓存，未使用缓存 Action。仓库默认工作流权限为只读，不允许工作流创建或批准 PR，仓库级 secret、variable 和 environment 均为空，未登记自托管 runner。`Linux checks` 只能在 GitHub 托管的 `ubuntu-24.04` 运行，PR 作业没有可读取的发布凭据或签名密钥，也无法到达维护者机器。[CI 工作流](../../../.github/workflows/ci.yml)
- 审批行为和 fork PR 的实际运行记录仍缺，须由其他 GitHub 账号提交 PR 后才能取得。仓库现有 6 个 PR 全部由 `QZQ-go` 从主仓分支发起，不属于 fork PR；唯一的公开 fork 是 `Sha1rholder/z-pet`，尚未提交 PR。仓库只有 `QZQ-go` 一个协作者，该账号没有可用的组织，维护者无法自行产生 fork PR。审批策略本次未能经 API 读回，以仓库 Actions 设置页为准，沿用 2026-12-08 的记录。[GitHub 审批规则](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks) · [审批策略选项](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#controlling-changes-from-forks-to-workflows-in-public-repositories)
- 解除条件：其他 GitHub 账号向 `main` 或 `dev` 提交 fork PR 后，具备写权限的维护者检查改动并批准运行，记录审批状态、`Linux checks` 结果、所用 runner 和工作流权限，再勾选[迁移清单](../../ops/public-source-migration-checklist.md)阶段 6 的对应项。
