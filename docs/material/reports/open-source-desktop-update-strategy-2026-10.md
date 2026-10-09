# z-pet 开源桌面应用发行与更新策略调研

> 调研日期：2026-10-09
> 范围：Tauri 桌面发行、应用内更新、开源桌面软件更新体验
> 结论状态：方案输入，不代表当前代码已实现

## 结论

z-pet 应把“应用更新”设计成签名的整包更新，而不是要求用户重新下载、卸载和安装。应用运行时把用户套组、偏好、聊天历史和凭据放在 app local data 中，更新只替换应用包本身；更新器下载对应平台的签名包，校验通过后由用户选择何时退出并切换版本。

第一版推荐这条用户流程：

1. 应用启动完成后延迟约 30 秒检查一次更新，之后按 12 小时周期检查；网络失败静默退避，不阻塞启动。
2. 有新版本时在“高级 → 关于”显示版本号、发布日期、变更说明和“下载更新”。
3. 下载显示进度。下载失败可以重试，当前版本继续可用。
4. 下载和签名校验完成后显示“重启更新”。用户主动点击后才安装；有进行中的 Hatch、AI 请求或其他不可中断工作时，先提示稍后更新。
5. Windows 的安装器会按平台限制自动退出应用并负责安装器侧的重启行为；macOS 安装完成后由应用显式 relaunch。用户不需要手工运行安装器，但验收必须覆盖安装位置、权限和重启后的版本确认。

第一版不承诺静默强制更新、差分包、应用内回滚或跨平台统一的系统包管理。Linux 若未来分发 Flatpak、Snap、deb 或 rpm，应优先交给对应包管理器；若需要应用内更新，使用 Tauri updater 支持的 AppImage 通道。

这里的“自动更新”只表示自动检查和可选下载，不表示后台强制安装。安装前必须由宿主统一执行 quiesce：阻止新的不可恢复任务、等待或中止正在写入的数据、完成偏好和聊天数据库的持久化，再把退出交给安装器。z-pet 有多个 WebView 窗口，更新器不能由每个窗口各自持有一个 JavaScript 单例；正式实现应由 Rust app-managed manager 持有唯一生命周期，窗口只订阅快照并发送用户操作。

## Tauri updater 能力与约束

Tauri v2 updater 覆盖 Windows、macOS 和 Linux，支持静态 JSON 或动态更新服务器。生产环境强制 HTTPS；每个更新包必须有签名，公钥嵌入应用配置，私钥只能放在发行 CI 中。官方明确说明签名不能关闭，私钥丢失后，已有安装用户无法继续接收新版本。

静态 JSON 至少需要版本、平台包 URL 和签名。更新包由构建器生成：macOS 使用 `.app.tar.gz` 和 `.sig`，Windows 可直接复用签名的 NSIS `.exe` / MSI `.msi` 与对应 `.sig`，Linux AppImage 使用对应文件和 `.sig`；不要把 Windows updater artifact 误写成另一套独立包格式。应用可以把 `download()` 与 `install()` 分开，避免下载完成后立即打断用户工作。Windows 安装步骤会因安装器限制自动退出当前应用；macOS/Linux 安装后需要显式重启。

来源：[Tauri v2 Updater 官方文档](https://v2.tauri.app/plugin/updater/)、[Tauri updater JavaScript API](https://v2.tauri.app/reference/javascript/updater/)。

Tauri updater 的 artifact `.sig` 只证明更新包通过发布私钥验签；它不等于 macOS Apple Developer ID 签名或 notarization。macOS 发行门禁应拆成两条：updater 公钥 / artifact 签名长期保管，以及 Developer ID、notary 和 staple 的平台签名流程。不能因为 updater 验签通过就承诺绕过 Gatekeeper。来源：[Tauri macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)。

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

- `src-tauri/tauri.conf.json` 当前只声明 `app`、`dmg` 和 `nsis` bundle，没有 updater artifacts、更新 endpoint 或公钥。
- `.gitea/workflows/ci.yml` 当前做测试、构建检查和 macOS 编译；Windows workflow 是手动验证，现有注释说明 Windows runner 已下线。
- 仓库 remote 是自建 Gitea：`qzq.zone/gitea/QZQ/z-pet`。当前没有发布 workflow，也没有静态 `latest.json` 资产约定。
- 用户数据已经按 app local data、偏好、聊天数据库、资源和凭据分层保存；这为整包更新保留数据提供了基础，但更新前仍要覆盖正在写入时的退出保护。
- 控制台“高级 → 关于”已有版本和许可证信息，适合承接更新状态与手动检查入口。

因此，接入更新器之前必须先确定发布源、签名公钥、CI 私钥 secret、平台 runner 和 release asset 命名；仅添加前端“检查更新”按钮不能形成可用的发行链路。

## 推荐的发布协议

### 渠道

先只做 `stable`。待稳定发行流程验证后再增加 `beta`，每个渠道使用独立静态 JSON 和 release 资产。版本使用 SemVer，tag 使用 `vX.Y.Z`，更新器只接受高于当前版本的版本。

### 资产

每次发布至少包含：

- macOS：Apple 签名 / notarized `.app`、updater `.tar.gz` 和 `.sig`；
- Windows：签名的 NSIS `.exe` 或 MSI `.msi` 及对应 `.sig`；
- Linux：若发布 AppImage，再加入 AppImage updater 资产和 `.sig`；其他 Linux 包由系统渠道负责。

`latest.json` 应按平台列出 URL 和签名，发布到 Gitea Release 资产或专用 HTTPS 静态存储。应用配置只写稳定 endpoint 和公钥，不接受用户输入的 endpoint。

### 密钥

首次发行前生成长期 updater keypair。公钥可以提交到仓库；私钥和密码只能进入 Gitea CI secret 或受控发布机。发布检查必须确认：secret 存在、签名文件生成、静态 JSON 中的签名和 URL 都存在。密钥轮换要另立任务，不能随普通版本发布临时替换公钥。

## 分阶段开发方案

### Phase 0：发行前置决策

- 确认 stable 发布源是 Gitea Release 资产还是独立 CDN。
- 确认 macOS 和 Windows 的正式 runner；当前 Windows runner 缺失，不能把跨平台自动发布写成已具备能力。
- 生成并托管 updater keypair，登记私钥恢复责任人和轮换方案。
- 确认 NSIS 是否作为 Windows 唯一更新渠道；MSI 可保留为手动安装资产。

### Phase 1：更新器基础设施

- 接入 Tauri updater；由 Rust app-managed manager 统一持有 updater，优先由 native manager 调用 app restart，避免为所有 WebView 扩大 `process:allow-restart` 权限。若最终使用 process plugin，也只给 console capability 授权，并纳入命令 policy / capability 审计。
- 在 `tauri.conf.json` 配置 HTTPS endpoint、公钥、updater artifacts 和 Windows passive install mode。
- 在 Gitea release workflow 中构建各平台包、签名、生成 `latest.json` 并上传资产。
- 为每个平台保留“没有更新”“更新可用”“签名不通过”“网络失败”“下载失败”的诊断分类；不记录凭据、完整 URL query 或更新包内容。

### Phase 2：应用内状态与控制台

- 新建由宿主驱动的 `AppUpdateService` / update manager，负责检查节流、单飞请求、更新资源生命周期、下载进度、安装和 relaunch；窗口只订阅快照，不直接持有 updater 细节。
- 启动延迟检查 + 周期检查；增加手动检查入口。开发 server 和浏览器预览显示“仅已安装发行版支持更新”，不访问 release endpoint。
- 在现有“高级 → 关于”增加版本状态、变更说明、下载进度、“重启更新”和错误重试；下载完成不自动退出。
- 将更新偏好作为 app-scoped 设置保存，至少支持 `自动检查`、`仅手动`、`关闭` 三种状态。默认 `自动检查`；关闭后仍保留手动入口时需要用户主动开启，或明确说明关闭会隐藏自动检查。

### Phase 3：任务保护与验证

- 更新安装前通过统一 native quiesce gate 检查 Hatch、AI 请求、聊天流和其他会写入 app local data 的活动；先原子地进入 draining，阻止新工作，再等待或中止已有工作并 flush 持久化。当前退出路径只会取消 AI stream；Hatch 的 pipeline 去重集合、直接 execute 子进程、assistant waiting 状态和其他写操作还没有一个完整的全局 gate，因此这一步不能只靠 UI 的 busy 标记完成。
- 不把 `download()` 的 `close()` 当作取消或断点续传协议。第一版只承诺超时 / 失败后的重新下载和状态回收；跨进程保留下载、断点续传和安装包缓存策略需要另一次实机验证后再承诺。
- 覆盖冷启动、离线、失效 JSON、错误签名、下载中断、重复点击、已下载重复检查、Windows 自动退出和 macOS relaunch。
- 使用隔离测试 endpoint / fixture 做版本矩阵测试；不在单元测试中伪造“签名成功”来替代一次真实打包验签。
- 将 release workflow、签名 secret、资产命名和 latest JSON 验证加入 `docs/ops/release-checklist.md`。

### Phase 4：后续增强

- beta 渠道和渠道切换；
- “下载后自动安装但只在下次退出时应用”的可选策略；
- 最低支持版本 / 紧急安全更新；
- Linux AppImage 与系统包提示的统一说明；
- 在有可靠备份和安装失败证据后再评估回滚，不作为第一版承诺。

## 验收标准

开发完成后，至少要能证明：

1. 已打包应用可从静态 HTTPS JSON 检查到比当前版本高的版本。
2. 公钥不匹配或签名损坏时，包不会安装，当前版本仍可启动。
3. 下载过程不会阻塞桌宠、聊天或控制台；下载完成后用户能看到“重启更新”。
4. 用户未点击安装前，应用不会自行退出；点击安装后各平台退出 / relaunch 行为符合官方限制。
5. app local data、套组、偏好、聊天历史和凭据在更新后仍可读取。
6. 网络失败、服务器无更新、重复检查和下载中断后的重新下载都有稳定状态，且不会污染诊断中的敏感数据；若实现下载取消，必须验证后端请求中断和资源回收，不能把 `close()` 当成断点续传。
7. release workflow 能生成包、签名、`.sig` 和完整 `latest.json`，并在缺少 signing secret 或平台资产时阻止发布。

## 暂不纳入

- 自建差分更新协议；
- 用户可填写更新服务器；
- 无提示的强制重启；
- 自动回滚和多版本并存；
- 跨进程断点续传和下载完成后的隐式安装；
- 仅为更新而新增遥测；
- 在当前没有 Windows runner 的前提下宣称已具备 Windows 自动发布。
