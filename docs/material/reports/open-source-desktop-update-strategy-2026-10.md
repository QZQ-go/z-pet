# z-pet 开源桌面应用发行与更新策略调研

> 调研日期：2026-10-09
> 范围：Tauri 桌面发行、应用内更新、开源桌面软件更新体验
> 结论状态：方案输入；2026-10-10 的代码实施与未完成验收以任务交接为准

> 后续维护者决策（2026-10-09）：updater 私钥由 qzq 长期保管并另留恢复备份，CI 保密配置或受控发布环境取用；GitHub Release 与自建 Gitea 双源，同版本同平台复用同一次构建和 updater 签名的包，GitHub 优先，不可达或持续低速时自动转 Gitea；仅提供 stable 的 macOS / Windows 官方发行，Linux 由感兴趣者自行打包；全部正式 Release 手工发布，不随代码提交或 tag 自动发布，不要求恢复 Windows CI runner；Windows 仅采用 NSIS `.exe` 安装和更新渠道，不提供 MSI；macOS 首版采用免费 ad-hoc 签名，不购买 Apple 会员，不要求 Developer ID / notarization；Windows 首版不购买系统代码签名证书、不做 Authenticode 签名。接受首次安装可能出现系统提示或需要额外允许步骤，updater 包签名仍为两平台硬门禁。维护者已确认全部前置决策，当前实现与交接以 [ZP-2026-0112](../../tasks/verifying/ZP-2026-0112-desktop-release-and-update-strategy.md) 为准。

## 结论

z-pet 应把“应用更新”设计成签名的整包更新，而不是要求用户重新下载、卸载和安装。应用运行时把用户套组、偏好、聊天历史和凭据放在 app local data 中，更新只替换应用包本身；更新器下载对应平台的签名包，校验通过后由用户选择何时退出并切换版本。

第一版推荐这条用户流程：

1. 应用启动完成后延迟约 30 秒检查一次更新，之后按 12 小时周期检查；网络失败静默退避，不阻塞启动。
2. 有新版本时在“高级 → 关于”显示版本号、发布日期、变更说明和“下载更新”。
3. 下载显示进度。下载失败可以重试，当前版本继续可用。
4. 下载和签名校验完成后显示“重启更新”。用户主动点击后才安装；有进行中的 Hatch、AI 请求或其他不可中断工作时，先提示稍后更新。
5. Windows 的安装器会按平台限制自动退出应用并负责安装器侧的重启行为；macOS 安装完成后由应用显式 relaunch。用户不需要手工运行安装器，但验收必须覆盖安装位置、权限和重启后的版本确认。

第一版只提供 stable 的 macOS / Windows 官方安装包和应用内更新，不承诺静默强制更新、差分包、应用内回滚或跨平台统一的系统包管理。Linux 由感兴趣者自行打包，不提供官方包和更新 feed；若未来改变官方平台范围，需要另立任务确认。

这里的“自动更新”只表示自动检查和可选下载，不表示后台强制安装。安装前必须由宿主统一执行 quiesce：阻止新的不可恢复任务、等待或中止正在写入的数据、完成偏好和聊天数据库的持久化，再把退出交给安装器。z-pet 有多个 WebView 窗口，更新器不能由每个窗口各自持有一个 JavaScript 单例；正式实现应由 Rust app-managed manager 持有唯一生命周期，窗口只订阅快照并发送用户操作。

## Tauri updater 能力与约束

Tauri v2 updater 覆盖 Windows、macOS 和 Linux，支持静态 JSON 或动态更新服务器。生产环境强制 HTTPS；每个更新包必须有签名，公钥嵌入应用配置，私钥仅由 CI 保密配置或 qzq 受控发布环境取用。官方明确说明签名不能关闭，私钥丢失后，已有安装用户无法继续接收新版本。插件支持 Linux 不代表本任务承诺官方 Linux 更新。

静态 JSON 至少需要版本、平台包 URL 和签名。更新包由构建器生成：macOS 使用 `.app.tar.gz` 和 `.sig`，Windows 可直接复用签名的 NSIS `.exe` / MSI `.msi` 与对应 `.sig`，Linux AppImage 使用对应文件和 `.sig`；不要把 Windows updater artifact 误写成另一套独立包格式。本任务的 Windows 渠道已确认仅使用 NSIS `.exe`，MSI 只作为上游能力说明，不是 z-pet 的发行承诺。应用可以把 `download()` 与 `install()` 分开，避免下载完成后立即打断用户工作。Windows 安装步骤会因安装器限制自动退出当前应用；macOS/Linux 安装后需要显式重启。

来源：[Tauri v2 Updater 官方文档](https://v2.tauri.app/plugin/updater/)、[Tauri updater JavaScript API](https://v2.tauri.app/reference/javascript/updater/)。

Tauri updater 的 artifact `.sig` 只证明更新包通过发布私钥验签；它不等于 macOS Apple Developer ID 签名或 notarization。macOS 发行门禁必须区分 updater 包验签与平台运行验证。维护者已确认首版不付费，采用 ad-hoc 签名，不要求 Developer ID、notary 或 staple；ad-hoc 不建立 Apple 认证的开发者身份，用户可能仍需要在系统安全设置中单独允许应用打开，首次安装和更新后的实际行为必须通过真实下载包验收。未来如采用 Developer ID，需另行落实 notarization 和 staple，不能因为 updater 验签通过就承诺绕过 Gatekeeper。来源：[Tauri macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)。

Windows 首版同样不购买系统代码签名证书，不做 Authenticode 签名；这不影响 updater `.sig` 的生成与校验。首次安装可能出现未知发布者 / SmartScreen 提示，发布说明需要记录真实下载包验证过的额外确认步骤，不能承诺无系统安全提示。来源：[Tauri Windows code signing](https://v2.tauri.app/distribute/sign/windows/)。

## 竞品观察

| 软件 | 更新行为 | 对 z-pet 的启发 |
| --- | --- | --- |
| VS Code | Windows/macOS 默认自动检查和更新；状态明确区分检查、下载、已下载和“Restart to Update”。Linux 通常交给系统包管理器；portable 包不承诺自动更新。 | 更新状态要可见；“已下载，重启更新”比静默退出更适合桌面工作流；发行渠道决定更新责任。 |
| Obsidian | 桌面端周期检查，更新通常在重启时应用；设置支持手动检查和关闭自动更新。应用版本和 installer 版本存在不同更新路径。 | UI 要区分应用版本、更新可用和重启入口；z-pet 应优先统一为 Tauri 整包更新，避免让用户理解两套安装器。 |
| Joplin | 启动后延迟检查，之后周期检查；后台下载但不在下载完成后自动安装，界面通过 `UpdateDownloaded` 决定何时 `quitAndInstall`。 | 检查、下载、安装、退出应是四个状态；下载失败和安装失败必须保持可恢复。 |
| Element Desktop | 首次检查延迟，之后定时轮询；已下载更新时避免重复下载；Linux 关闭应用内自动更新。 | 需要避免重复检查/重复下载；平台支持范围要明确。 |
| KeePassXC | 更强调用户明确同意联网；提供启动检查开关和手动检查；Linux 主要依赖发行渠道。 | 设置中应有自动检查开关，敏感用户仍可只用手动检查。 |

来源：[VS Code FAQ](https://code.visualstudio.com/docs/supporting/faq)、[VS Code update configuration](https://github.com/microsoft/vscode/blob/main/src/vs/platform/update/common/update.config.contribution.ts)、[VS Code menu update states](https://github.com/microsoft/vscode/blob/main/src/vs/platform/menubar/electron-main/menubar.ts)、[Obsidian updates](https://obsidian.md/help/updates)、[Joplin AutoUpdaterService](https://raw.githubusercontent.com/laurent22/joplin/dev/packages/app-desktop/services/autoUpdater/AutoUpdaterService.ts)、[Element Desktop updater](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/desktop/src/updater.ts)、[KeePassXC release notes](https://keepassxc.org/blog/2020-07-07-2.6.0-released/)。

## z-pet 一级对标补充

仓库的一级开源对标基线是 OpenBitFun、OpenClaw、OpenCode 和 ZCode。与本问题最相关的是前三者；ZCode 主要是 provider / 账号连接参考，不作为桌面更新器的主要证据。

| 项目 | 可借鉴的发行 / 更新事实 | 对 z-pet 的边界 |
| --- | --- | --- |
| OpenBitFun | 发布页同时出现平台安装包、签名文件、公钥文件和 `latest.json` / `latest-v1.json` 一类更新清单，并区分 beta 资产；近期发布说明还专门修复 Linux deb updater feed 和 updater lifecycle。 | 这是最接近 z-pet 的桌面发行参考：需要 release 资产、清单、签名、渠道和平台包一起交付。具体 feed 字段和生命周期仍应以 z-pet 自己的 Tauri 版本为准。 |
| OpenClaw | 主要是 Gateway / CLI / 服务型项目，更新命令包含 channel、dry-run、`--no-restart`、状态、清理和修复 / recovery 路径；发布物也带有版本清单。 | 借鉴“更新状态、失败恢复和可诊断性”，不复制其常驻服务、CLI 重启和多渠道运维复杂度。z-pet 的第一版仍以桌面端用户主动重启为主。 |
| OpenCode | 桌面端存在 beta 安装资产，但主发行方式仍覆盖 npm、Homebrew、Scoop、Chocolatey 等包管理渠道。 | 更新责任必须跟随安装渠道：包管理器安装由包管理器负责，桌面安装包才由应用内 updater 负责。z-pet 首版要明确支持的安装渠道，不能把所有渠道都承诺为同一套应用内更新。 |

来源：[OpenBitFun Releases](https://github.com/GCWing/OpenBitFun/releases)、[OpenClaw update CLI](https://github.com/openclaw/openclaw/blob/main/docs/cli/update.md)、[OpenClaw releases](https://github.com/openclaw/openclaw/releases/)、[OpenCode repository](https://github.com/anomalyco/OpenCode)。以上是发行页和公开文档层面的方案输入；未把上游未固定的内部实现当作 z-pet 的现状。

## z-pet 当前发行事实

2026-10-10 实施交接：仓库已接入 Tauri updater artifacts、公钥和 GitHub/Gitea stable feed 配置，并提供发行清单生成脚本与控制台更新生命周期；以下事实条目保留为实施前基线，实际验收以 [ZP-2026-0112](../../tasks/verifying/ZP-2026-0112-desktop-release-and-update-strategy.md) 和发行清单为准。

- `src-tauri/tauri.conf.json` 的目标 bundle 仍为 `app`、`dmg` 和 `nsis`；updater artifacts、公钥和双源 endpoint 已接入，真实发布配置与包验收仍待完成。
- `.gitea/workflows/ci.yml` 当前做测试、构建检查和 macOS 编译；Windows workflow 是手动验证，现有注释说明 Windows runner 已下线。
- 仓库 remote 是自建 Gitea：`qzq.zone/gitea/QZQ/z-pet`。当前没有发布 workflow，也没有静态 `latest.json` 资产约定。
- 用户数据已经按 app local data、偏好、聊天数据库、资源和凭据分层保存；这为整包更新保留数据提供了基础，但更新前仍要覆盖正在写入时的退出保护。
- 控制台“高级 → 关于”已有版本和许可证信息，适合承接更新状态与手动检查入口。

因此，接入更新器之前必须先落实发布源、签名公钥、私钥的受控取用、各平台构建环境和 release asset 命名；仅添加前端“检查更新”按钮不能形成可用的发行链路。维护者已选择人工发布，不要求恢复 Windows runner 或接入代码事件触发的 Release。

## 推荐的发布协议

### 渠道

仅做 `stable`，beta 不在本任务范围内。版本使用 SemVer，tag 使用 `vX.Y.Z`，更新器只接受高于当前版本的版本。全部正式 Release 由维护者手工选择版本、commit 和发布时机；脚本可辅助打包、签名和校验，push、合并或 tag 事件不得自动创建正式 Release、上传正式资产或推进更新清单。Windows 持续采用手工构建 / 发布路径，不以恢复 CI runner 为依赖。

### 资产

每次官方发布至少包含：

- macOS：免费 ad-hoc 签名的 `.app` 及 `.dmg` 分发包、updater `.tar.gz` 和独立 `.sig`，不以 Developer ID / notarization 为首版发布依赖；
- Windows：无 Authenticode 签名的 NSIS `.exe` 及对应 updater `.sig`，不提供 MSI，不以付费系统代码签名证书为首版发布依赖。

Linux 不加入官方发行清单；自行构建时更新服务返回 unsupported，不访问官方更新源。

`latest.json` 应按平台列出 URL 和签名，按维护者确认的安排发布到 GitHub Release 与自建 Gitea。两端同版本包的字节内容、签名和平台集一致，清单 URL 可各自指向本源；发布流程以 SHA-256 核对镜像产物，资产上传齐备后才推进该源清单。应用配置只写受控的稳定 endpoint 和公钥，不接受用户输入的 endpoint。源码与构建可继续保留在 Gitea，无需因 GitHub 分发迁移代码主仓。

检查清单和下载更新包均优先 GitHub，不可达或包下载持续低速时自动尝试 Gitea。检查清单和下载更新包是不同阶段，Tauri `endpoints` 配置不能替代更新包下载的切源实现。低速按实际包下载字节 / 时间测得；连接超时、预热、观测窗口和阈值作为可调工程参数，初始建议与边界见任务正文。每次包下载最多自动从 GitHub 转到 Gitea 一次，中止原请求并回收资源后从头下载；备用源必须为同版本、同平台、同签名，不因镜像落后降级，也不把坏签名作为网络失败静默处理。native manager 必须验证不可达、持续低速、真正取消原请求、镜像不同步和签名错误。来源：[Tauri v2 Updater 官方文档](https://v2.tauri.app/plugin/updater/)。

### 密钥

首次发行前生成长期 updater keypair，qzq 为长期保管与恢复责任人并保留安全恢复备份。公钥可以提交到仓库；私钥和密码只能进入 Gitea CI secret 或受控发布环境，CI 取用用于人工触发的签名步骤，不意味着代码事件自动发布。发布检查必须确认：必需签名凭据可用、签名文件生成、静态 JSON 中的签名和 URL 都存在。密钥轮换要另立任务，不能随普通版本发布临时替换公钥。

## 分阶段开发方案

### Phase 0：已确认决策与前置安排落实

- GitHub Release 与自建 Gitea 双源、GitHub 优先及不可达 / 持续低速自动切源已确认；落实 stable endpoint、资产布局和可调切源参数。
- stable macOS / Windows 与全部正式 Release 人工发布已确认；落实受控构建环境和可复现的手工步骤，不要求恢复 Windows CI runner。
- 生成并托管 updater keypair，登记私钥恢复责任人和轮换方案。
- NSIS `.exe` 已确认作为 Windows 唯一安装与更新渠道，不提供 MSI。
- macOS 免费 ad-hoc 签名、Windows 首版无 Authenticode 签名及首次安装可能需要额外确认步骤已确认；落实构建签名和真实安装 / 更新验收，updater 包签名仍为两平台硬门禁。维护者已确认全部前置决策并要求任务进入 ready。

### Phase 1：更新器基础设施

- 接入 Tauri updater；由 Rust app-managed manager 统一持有 updater，优先由 native manager 调用 app restart，避免为所有 WebView 扩大 `process:allow-restart` 权限。若最终使用 process plugin，也只给 console capability 授权，并纳入命令 policy / capability 审计。
- 在 `tauri.conf.json` 配置 HTTPS endpoint、公钥、updater artifacts 和 Windows passive install mode。
- 提供人工发布步骤与构建、签名、清单生成和校验辅助脚本；维护者手工将产物发布到 GitHub / Gitea，同版本同平台复用同一份已签名产物，核对两端内容和资产完整性后才推进各源清单。上传凭据与 updater 私钥分开管理，不配置代码事件触发的正式发布。
- 为每个平台保留“没有更新”“更新可用”“签名不通过”“网络失败”“下载失败”的诊断分类；不记录凭据、完整 URL query 或更新包内容。

### Phase 2：应用内状态与控制台

- 新建由宿主驱动的 `AppUpdateService` / update manager，负责检查节流、单飞请求、GitHub 优先与失败 / 持续低速切源、更新资源生命周期、下载进度、安装和 relaunch；窗口只订阅快照，不直接持有 updater 细节。
- 启动延迟检查 + 周期检查；增加手动检查入口。开发 server 和浏览器预览显示“仅已安装发行版支持更新”，不访问 release endpoint。
- 在现有“高级 → 关于”增加版本状态、变更说明、下载进度、“重启更新”和错误重试；下载完成不自动退出。
- 将更新偏好作为 app-scoped 自动检查开关保存，默认开启；关闭只停止后台检查，仍保留用户主动的手动检查入口，与任务中的“手动检查始终可用”保持一致。

### Phase 3：任务保护与验证

- 更新安装前通过统一 native quiesce gate 检查 Hatch、AI 请求、聊天流和其他会写入 app local data 的活动；先原子地进入 draining，阻止新工作，再等待或中止已有工作并 flush 持久化。当前退出路径只会取消 AI stream；Hatch 的 pipeline 去重集合、直接 execute 子进程、assistant waiting 状态和其他写操作还没有一个完整的全局 gate，因此这一步不能只靠 UI 的 busy 标记完成。
- 不把 `download()` 的 `close()` 当作取消或断点续传协议。第一版只承诺超时 / 失败后的重新下载和状态回收；跨进程保留下载、断点续传和安装包缓存策略需要另一次实机验证后再承诺。
- 覆盖冷启动、离线、失效 JSON、错误签名、下载中断、持续低速、切源时真正取消原请求、镜像不同步、重复点击、已下载重复检查、Windows 自动退出和 macOS relaunch。
- 使用隔离测试 endpoint / fixture 做版本矩阵测试；不在单元测试中伪造“签名成功”来替代一次真实打包验签。
- 将人工发布步骤、签名凭据、双源资产一致性、资产命名和 latest JSON 验证加入 `docs/ops/release-checklist.md`。

### Phase 4：后续增强

- beta 渠道和渠道切换（仅潜在后续，另需范围决策）；
- “下载后自动安装但只在下次退出时应用”的可选策略；
- 最低支持版本 / 紧急安全更新；
- 在有可靠备份和安装失败证据后再评估回滚，不作为第一版承诺。

## 验收标准

开发完成后，至少要能证明：

1. 已打包应用可从静态 HTTPS JSON 检查到比当前版本高的版本。
2. 公钥不匹配或签名损坏时，包不会安装，当前版本仍可启动。
3. 下载过程不会阻塞桌宠、聊天或控制台；下载完成后用户能看到“重启更新”。
4. 用户未点击安装前，应用不会自行退出；点击安装后各平台退出 / relaunch 行为符合官方限制。
5. app local data、套组、偏好、聊天历史和凭据在更新后仍可读取。
6. 网络失败、服务器无更新、重复检查和下载中断后的重新下载都有稳定状态，且不会污染诊断中的敏感数据；若实现下载取消，必须验证后端请求中断和资源回收，不能把 `close()` 当成断点续传。
7. 人工发布步骤与辅助脚本能生成包、签名、`.sig` 和完整 `latest.json`，在缺少必需签名凭据或平台资产时阻止发布；代码提交、合并和 tag 均不自动创建正式 Release 或推进清单。
8. GitHub 不可达或持续低速时可自动转 Gitea，原下载请求真正中止，备用包与当前更新版本、平台、签名一致；镜像落后不降级，坏签名拒绝安装并报告。
9. macOS 真实下载包的 ad-hoc 签名有效，首次安装允许步骤、应用内更新和重启可验证，发布说明如实记录系统提示与边界，不承诺 Developer ID / notarization。
10. Windows 无 Authenticode 签名的真实下载包完成首次安装、应用内更新和重启验收，发布说明记录实际未知发布者 / SmartScreen 提示及额外确认步骤，不以付费系统证书为首版发布依赖。

## 暂不纳入

- 自建差分更新协议；
- 用户可填写更新服务器；
- 无提示的强制重启；
- 自动回滚和多版本并存；
- 跨进程断点续传和下载完成后的隐式安装；
- 仅为更新而新增遥测；
- 代码事件触发的正式 Release、Windows CI runner 恢复和官方 Linux 包 / 更新支持。
