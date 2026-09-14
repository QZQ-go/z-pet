# OpenBitFun macOS JavaScript 运行时分发调查

- 调查日期：2026-09-14
- 调查对象：[GCWing/OpenBitFun](https://github.com&#47;GCWing&#47;OpenBitFun)（原 BitFun）
- 重点版本：[v1.0.0-beta](https://github.com&#47;GCWing&#47;OpenBitFun&#47;releases&#47;tag&#47;v1.0.0-beta)，发布于 2026-09-10
- 证据范围：官方仓库源码、发布工作流及 `OpenBitFun_1.0.0-beta_darwin-aarch64.app.tar.gz`
- 关联任务：[ZP-2026-0022](../../tasks/verifying/ZP-2026-0022-pi-integration-readiness.md)

## 调查问题

OpenBitFun 安装到 macOS 时，是否随应用安装或自动准备 Node 环境；它是否能为 z-pet 的 Pi 执行层提供“不依赖 Node”的现成打包方案。

这里需要区分三个不同目标：

1. 不依赖开发机上的绝对 Node 路径和仓库源码目录。
2. 最终用户无需自行安装 JavaScript 运行时。
3. 产品实现完全不使用 Node、Bun 或其他 JavaScript 运行时。

三者不能互相替代。一个应用可以满足第一项，却仍要求用户准备运行时；也可以让核心功能不依赖运行时，但让插件、MiniApp 或第三方 harness 依赖它。

## 结论

OpenBitFun v1.0.0-beta 的 macOS 安装包没有附带独立的 `node`、`nodejs`、`bun`、`npm` 或 `npx` 可执行文件，也没有证据表明安装应用时会自动下载或安装 Node。

OpenBitFun 的核心 Agent Runtime 是 Rust 组件。部分扩展能力仍会探测或要求系统已有的 Node / Bun：DSH 需要用户在远端主机安装 Node 22 及全局 npm 包；MiniApp 会从 `PATH`、Homebrew、Volta、nvm、fnm 等位置寻找现有运行时；OpenCode extension host 的自包含 Bun sidecar 仍被上游文档列为待完成的分发工作。因此，它提供的是“核心原生化、可选能力按需依赖运行时”的边界设计，不是一个已经完成的“桌面应用顺手把 Node 环境装好”的范例。

对 z-pet 更有参考价值的是它对核心、扩展宿主和第三方 harness 的分层，以及运行时探测和错误提示；不能直接把它当作 Pi 的 Node 打包实现。

## 发布包检查

从官方 GitHub Release 获取 arm64 macOS 产物后，检查归档目录、可执行权限文件、Mach-O 类型和 Tauri 资源目录。发布资产约 97.6 MB。

归档中可执行权限文件只有：

- `OpenBitFun.app/Contents/MacOS/openbitfun-desktop`：arm64 Mach-O 主程序。
- `OpenBitFun.app/Contents/Resources/flashgrep/flashgrep-aarch64-apple-darwin`：arm64 Mach-O 辅助程序。

未发现独立 Node / Bun 可执行文件或 `Contents/Frameworks` 中的 JavaScript 运行时。应用资源中存在 JavaScript 入口和 npm 包，例如 `resources/ext-host/extension-host.js`、`worker_host.js` 及 DSH profile 的 `node_modules`；这说明“打包了 JavaScript 代码或依赖”不等于“打包了执行这些代码的运行时”。

## 源码证据

### 核心 Agent Runtime

[桌面端 Cargo 配置](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;main&#47;src&#47;apps&#47;desktop&#47;Cargo.toml)直接依赖仓库内的 `openbitfun-agent-runtime` Rust crate。主程序的核心 Agent 能力不是通过随包启动一个 Node Agent 进程实现。

### DSH 集成

[DSH profile 客户端](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;main&#47;src&#47;crates&#47;interfaces&#47;acp&#47;src&#47;client&#47;dsh_profile.rs#L393-L410)明确区分 bridge 与 harness：OpenBitFun 随包提供 bridge，但要求目标主机使用 npm 全局安装 `@deepseek-ai/dsh`，并检查 Node 主版本至少为 22。缺失或版本过低时提供安装提示，没有静默安装 Node。

### MiniApp 运行时发现

[MiniApp runtime](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;main&#47;src&#47;crates&#47;contracts&#47;product-domains&#47;src&#47;miniapp&#47;runtime.rs#L89-L132)按 Bun、Node 的顺序发现运行时，并检查 `PATH`、Homebrew、Volta、`.bun`、`.nvm`、`.fnm` 等常见位置。这是对已有环境的探测，不是安装器。

[managed runtime](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;main&#47;src&#47;crates&#47;services&#47;services-core&#47;src&#47;managed_runtime.rs)还会识别 OpenBitFun 配置目录下的托管 Node 路径，但在本次检查的版本中未找到对应的下载、校验和安装流程。它目前表现为路径解析和环境合并能力，不能据此断言发布包会供应 Node。

### Extension host 与 Bun sidecar

[extension host README](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;main&#47;src&#47;apps&#47;extension-host&#47;README.md#build-and-launch)说明运行 extension host 仍需兼容的 Bun，或通过 `OPENBITFUN_BUN_COMMAND` 指定命令；签名 Bun sidecar 及自包含安装器被列为后续分发工作。

### 构建环境不等于用户运行环境

[桌面打包工作流](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;main&#47;.github&#47;workflows&#47;desktop-package.yml)会在 CI 中安装 Node 和 Bun 来构建前端与资源。CI 具备运行时只能证明构建需要它们，不能证明最终 `.app` 包含它们。对应的 [Tauri 配置](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;main&#47;src&#47;apps&#47;desktop&#47;tauri.conf.json)列出需打包的 JavaScript 资源，但没有把 Node 配置成 sidecar。

## 对 z-pet 的含义

ZP-2026-0022 原有“验证不依赖开发机 Node 路径或仓库源码目录的 macOS 打包方案”只约束开发机偶然环境不能成为发布契约，并不天然要求首版做到零外部依赖。

如果首版允许用户准备 Node，仍应满足以下底线：

- 明确支持的 Node 版本、安装前提和可配置路径。
- 发布产物包含生产用 Pi 入口与所需依赖，不从开发仓库临时取源码。
- 运行时发现结果可诊断；缺失、版本不兼容和路径错误应给出可行动提示。
- 子进程生命周期、版本握手、权限和许可仍按正式组件验收。

将私有 Node / Bun runtime、签名 sidecar、下载校验、升级和卸载机制做进安装包，会引入体积、签名、公证、供应链、补丁和跨架构维护成本。它适合作为后续用户体验优化，不应在当前没有普通用户零配置分发承诺时成为 Pi 集成阻塞条件。

## 局限

- 本次结论针对 v1.0.0-beta 发布包和 2026-09-14 获取的主分支源码；后续版本可能变化。
- 已检查静态发布产物和源码，没有在一台全新 macOS 账户上逐项执行所有可选功能。
- “发布包未附带运行时”不排除应用未来按需下载组件；本次源码检查只说明当前未发现可确认的 Node 自动供应链路。
