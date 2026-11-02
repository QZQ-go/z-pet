# 开源发行 Release Checklist

> 维护人：qzq
> 最后更新：2026-10-30（更新源改为 GitHub Release + qzq.zone 静态目录；新增受控测试通道，见 [update-test-channel.md](./update-test-channel.md)）
> 上次更新：2026-10-26（ZP-2026-0093 已验收：Pi 随包运行时 + 16 动作完整门禁，macOS arm64 / Windows x64 双平台通过；Linux 与安装器链路为不覆盖项）
> 适用范围：任何面向公开渠道的 z-pet 发行（tag、安装包、Release 发布）

> 2026-11-01 规划补充：Gitea 首发、GitHub 后接的开发范围见 [ZP-2026-0161](../tasks/ready/ZP-2026-0161-gitea-first-release-distribution.md)。本页下述源顺序与双源命令仍描述当前实现；新方案尚未落地，不可用这些命令推定 Gitea 单源发行已就绪。

## 桌面 updater 发行门禁（ZP-2026-0112）

正式 Release 由维护者手工触发。提交、合并和 tag 不会上传正式资产或推进更新清单。完成 macOS Apple Silicon 与 Windows x64 受控构建后，把同一批已签名产物放入临时 artifact 目录，并运行：

```bash
npm run release:manifests -- \
  --version <version> \
  --artifact-dir <artifact-dir> \
  --github-base-url https://github.com/QZQ/z-pet/releases/download/v<version> \
  --gitea-base-url https://qzq.zone/z-pet-updates/stable \
  --output-dir <manifest-dir>
```

命令中的 `--github-base-url` / `--gitea-base-url` 是当前版本 artifact 的下载基址，只用于填充 `latest.json` 中的包 URL；它们不是客户端长期访问的 feed endpoint。正式通道的 qzq.zone 侧是静态目录 `/var/www/z-pet-updates/stable/`（Gitea 1.27.3 没有 `releases/latest/download` 路由，且源码仓私有，不能作为更新源）。两个源的全部资产上传完成后，再分别发布对应的 `latest.json`：GitHub 走 Release 资产，qzq.zone 走该静态目录。应用配置只指向 `releases/latest/download/latest.json` 与 `https://qzq.zone/z-pet-updates/stable/latest.json` 这两个稳定 HTTPS endpoint。

发布前先跑一次静态 fixture 自检，确认校验器本身可用：

```bash
npm run release:verify-feed:fixture
```

两个源都上传并发布清单后，用校验器核对已发布内容（缺少该步骤时不得把清单视为已推进）：

```bash
npm run release:verify-feed -- \
  --github-dir <published-github-manifest-dir> \
  --gitea-dir <published-gitea-manifest-dir> \
  --current-version <current-version>
```

校验器检查平台范围（仅 `darwin-aarch64` / `windows-x86_64`）、HTTPS endpoint、非 MSI 资产、资源名含版本号、签名结构与 signed version、两源版本 / 签名 / 资源名一致，以及 `current-version` 到公告版本的更新判定。它不替代 minisign 密码学验签：签名验签仍由客户端下载路径和真实包验收负责。

### 更新源配置与测试包

- 客户端更新源以 `src-tauri/tauri.conf.json` 的 `plugins.updater.endpoints` 为唯一事实来源：index 0 是主源（GitHub Release），index 1 是下载失败或持续低速时唯一一次切换的镜像（`https://qzq.zone/z-pet-updates/stable/latest.json`，qzq.zone 上的静态目录）。`src-tauri/src/commands/app_update.rs` 只保留同值的 `DEFAULT_UPDATE_ENDPOINTS` 兜底，配置缺失或为空时才生效，并由 `updater_endpoints_come_from_the_shipped_config_with_a_documented_fallback` 断言与配置一致。
- 正式资产不再上传到 Gitea Release：Gitea 1.27.3 未实现 `releases/latest/download/<asset>` 路由，`QZQ/z-pet` 也是私有仓，匿名客户端取不到。qzq.zone 侧的清单与资产由 [受控更新测试通道](./update-test-channel.md) 描述的静态目录承载。
- 验收测试包指向受控测试通道，不必先发 Release，也不需要本地 HTTPS feed 或 `dangerousAcceptInvalidCerts`：复制 `ops/release/channels/test.example.json` 到 `local/release/test-channel.config.json`，填入通道随机段后用 `npm run tauri -- build --bundles app --config local/release/test-channel.config.json` 出包。完整流程、版本号规则与故障注入见 [受控更新测试通道](./update-test-channel.md)。这类包只允许装在验收机器上，不得上传到任何正式源，也不得计入发行资产。
- `.sig` 是 base64 包裹的 minisign 文本，`minisign -V` 之前必须先 `base64 -d`（直接传原文件会报 `Untrusted signature comment too long`）；清单里的 `signature` 字段用的仍是这层 base64 文本。

### 本机签名构建

发行构建前必须先准备受管 Python 资源（ZP-2026-0158 B）：`npm run build:python` 会按 `ops/authoring/python-runtime.lock.json` 校验并安装到 `src-tauri/resources/authoring/python/`，再由 `bundle.resources` 映射为 `authoring/`。`beforeBuildCommand` 只跑 `npm run build`，不会自动准备或校验该目录：缺失时构建仍成功，但应用内 `authoring_check` 会如实报 `runtime-managed-python: missing`，不计为完整发行。发行前确认 `python-runtime.json` 的版本与目标平台匹配，并按 [ADR 0011](../KB/decisions/0011-managed-python-distribution.md) 在真实安装包上复验组件版本、许可证收集与包体增量（归 ZP-2026-0158 E）。

macOS 使用 `bundle.macOS.signingIdentity: "-"`（ad-hoc）。`@tauri-apps/cli` 2.10.1 的 build 流程只认 `TAURI_SIGNING_PRIVATE_KEY` 的 base64 内容，不读 `TAURI_SIGNING_PRIVATE_KEY_PATH`：

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(base64 -i "$HOME/.config/z-pet-release/updater/updater.key" | tr -d '\n')"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat "$HOME/.config/z-pet-release/updater/updater.key.password")"
npm run tauri:build:macos
```

产物在 `src-tauri/target/release/bundle/`：`macos/z-pet.app`、`macos/z-pet.app.tar.gz` 与 `.sig`、`dmg/z-pet_<version>_aarch64.dmg`。发行构建不得使用 `--no-sign`；构建后必须确认 `.sig` 非空、`codesign -dv` 为 `Signature=adhoc`，并用 `plugins.updater.pubkey` 对 `.app.tar.gz` 验签。CLI 2.10.1 的 `.sig` trusted comment 不含 `version:`，因此 `requireSignedVersion` 目前不能开启。

Windows 发布机不持有私钥，签名在 Mac 上分离完成，不要把私钥复制到 Windows：

```bash
# 在持钥机器上，对从 Windows 取回的 .exe 签名（先用 SHA-256 核对同一个文件）
export TAURI_SIGNING_PRIVATE_KEY="$(base64 -i "$HOME/.config/z-pet-release/updater/updater.key" | tr -d '\n')"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat "$HOME/.config/z-pet-release/updater/updater.key.password")"
npm run tauri -- signer sign -f <z-pet_x.y.z_x64-setup.exe>
```

CLI 2.10.1 的 `signer sign --private-key-path` 直接读原始 minisign key 文件不生效，必须走上面的 base64 环境变量；签名后把 `.sig` 与 `.exe` 一起取回，并用 `plugins.updater.pubkey` 验签。Windows 构建若在本机触发 updater artifacts 而无私钥，`tauri build` 会以非零退出，但可复用的 NSIS 包已落盘；不能把这次 build 当作全流程成功。

### 发布前与产物

- 维护者人工选择待发布的版本、commit 和 stable 渠道；提交、合并和 tag 不得自动创建正式 Release、上传正式资产或推进更新清单。
- 在受控环境按固定 commit 完成 macOS Apple Silicon 与 Windows x64 构建，并保留构建日志、版本、架构和产物文件名。Windows 构建不依赖已下线的 CI runner。
- 首版官方渠道为 macOS `.app` / `.dmg` 与 Windows NSIS `.exe`；不上传 MSI，不承诺 Linux 官方更新。macOS 使用 ad-hoc 签名，Windows 不做 Authenticode 签名；这些平台签名边界不能替代 updater `.sig` 硬门禁。
- 每个平台都必须有安装包、updater artifact 与非空 `.sig`。确认 updater 公钥与当前应用配置一致；私钥、密码和上传凭据只能从 qzq 控制的 CI secret 或受控发布环境取用，工作区、构建产物和发布说明不得出现私钥或密码。当前受控环境为 qzq 本机 `~/.config/z-pet-release/updater/`（仓库外，目录 0700、密钥与密码 0600）；NAS 权限副本位于 `/home/qzq/backups/z-pet-release/`（目录 0700、文件 0600，`MANIFEST.sha256` 校验，2026-10-26 完成恢复演练）。该副本与私钥同目录保存口令，信任边界即 Mac 与 NAS 两台机器；不要把该目录纳入云同步或对外分享。CI secret 未配置，手工发布流程不依赖 CI 签名。
- 该 gate 强制使用 HTTPS，拒绝 MSI，并生成 `github/latest.json`、`gitea/latest.json` 与 `artifacts.sha256.json`。先核对 SHA-256 后把同一份 artifact 和对应签名上传到两个源；确认两个源资产齐全、版本相同且签名一致后，分别发布对应的 `latest.json`。缺包、缺签名、镜像不同步或校验不一致时不得推进任一源清单。

### 客户端和真实包验收

- 在真实 macOS 包上验证首次安装允许步骤、ad-hoc 签名、应用内更新和更新后重启；发布说明记录系统安全提示，不把 updater `.sig` 当作 Developer ID、notarization 或 Gatekeeper 通过证明。
- 在真实 Windows NSIS `.exe` 上验证首次安装、应用内更新和重启；发布说明记录未知发布者 / SmartScreen 及额外确认步骤，不声称 Authenticode 已签名。
- 验证更新状态、手动检查、下载进度、下载完成后不自动退出、重试和失败恢复。验证当前版本在签名错误、清单失效、包不可达、持续低速、镜像不同步时仍可运行。
- 验证 GitHub 不可达或持续低速时最多切换一次 Gitea，并确认原下载请求已真正中止、资源已回收；切源不得降级，坏签名不得按网络失败静默处理。Linux 自行构建时更新服务应返回 `unsupported` 且不访问官方清单。
- 更新前确认 app local data、套组、偏好、聊天历史和凭据已持久化；更新后读取结果与更新前一致。未完成真实 macOS / Windows 包验收时不得把任务或发行标记为完成。

### 发布回执

- 将版本、commit、目标平台 / 架构、两源清单地址、产物 SHA-256、签名验收、安装 / 更新 / 重启结果、未覆盖平台和剩余风险写入脱敏发布说明或本机 `local/` 报告；截图和原始包不入 Git。
- 任一 P0 验收失败、签名失败、资产缺失、镜像不同步或数据连续性失败，都必须阻止正式发布并修复后重新执行本节全部门禁。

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

2. **既有持久化门禁**：

   ```bash
   npm run ops:ai-persistence-e2e   # 保存 → 冷重启读回（ZP-2026-0084）
   npm run ops:preferences-e2e     # preferences 隔离 canonical（ZP-2026-0069）
   ```

3. **仓库通用门禁**：

   ```bash
   npm test
   npm run build
   npm run docs:check
   ```

   Rust 侧按变更范围补 `cargo test --lib`（发行前至少在打包目标平台各跑一次）。

## 真实 Provider 补充验收（可选，不能替代门禁）

真实账号只作为显式补充证据：由维护者手工在真实安装包上完成一次「保存 Key → 重启 → 首条消息」与一次「错误 Key → 修复」。不得把真实账号结果记录为密钥、正文或截图；provider 波动 / 限流导致的失败记录为「未验证」，不得用 loopback 结果冒充。

## 报告要求

- 每次发行保留一份脱敏 E2E 报告（本地 `local/`，不入库），发布说明只引用结论摘要。
- 报告必须记录：平台与架构、应用版本 / commit / dirty 状态、Pi SDK / Node / worker 协议与工件哈希、入口命令、各动作状态、失败恢复路径、逐 token 扫描完整性（含 WebView 持久网页存储）及唯一 credentials.json 排除项、未覆盖平台 / 场景与剩余风险。筛选运行最多为 partial-pass，不能作为完整门禁回执。
- 任何 P0 场景失败：先修复再重跑全量门禁；不允许以单项重跑通过替代全量。

## 当前已知边界（发布说明需如实声明）

- 2026-10-26 的 macOS Apple Silicon / Windows x64 当前 Pi 路线均已完整通过 11 动作；版本、工作区状态与剩余范围见[持久报告](../material/reports/pi-ai-release-gate-repair-2026-10-26.md)。此回执不替代候选发行 commit 的重新构建与验收。Linux 不在官方发行安装包范围。
- DComp 渲染模式按仓库约定不作为默认发行门禁。
- 安装器级安装 → 卸载 → 重装链路未纳入本门禁（使用隔离 debug .app / 独立 Windows 工件布局）。
- 聊天窗口 GUI 级键盘输入自动化未纳入（消息经生产 DOM composer 与 Pi streaming 发送）。
- 持久化加载超时 / 凭据文件权限失败 / 磁盘写入失败的实机注入由单元与 bootstrap 测试覆盖，未在桌面 E2E 注入。
