ID: ZP-2026-0039
Kind: feature
Priority: P1
Title: 文件助理内置 Node 运行时
Owner: qzq
Created: 2026-09-17
Updated: 2026-09-17
Scope: ai, packaging, runtime
Source: user-request（确认随安装包提供私有 Node 24，文件助理开箱即用）
Related: ZP-2026-0022, ZP-2026-0030

# 文件助理内置 Node 运行时

## 当前交接摘要

- 已确认当前问题：本机系统 Node 22.15.0 不满足 Pi 要求，应用自动退回普通聊天。
- 用户确认以随包分发固定版本私有 Node 24 替代默认依赖系统 Node；覆盖 macOS 已支持的文件助理路线。
- 已完成构建期运行时准备、包内定位、错误恢复提示、macOS CI 门禁与脱离开发环境的安装包验收；长期事实已回填产品、架构和构建文档。
- 本次交付为代码和本地 Apple Silicon `.app`，未正式发布；Developer ID 签名与公证仍属于后续发行验收。维护者随后确认 [ADR 0005](../../KB/decisions/0005-macos-apple-silicon-only.md)：macOS 仅支持 Apple Silicon，Intel 支持与验收已取消。

## 验收标准

- 构建下载来源和版本锁定，归档 SHA-256 校验通过才解包；分发完整 Node 许可声明。
- macOS 仅为 arm64 准备辅助可执行文件，并拒绝 Intel / Universal 构建，应用优先使用自己的固定版本运行时。
- 安装后的应用不依赖 Node、npm、Homebrew、shell 初始化文件或开发仓库；高级显式路径覆盖仍可用于排障。
- 实际 `.app` 移出仓库，以独立 HOME 和最小 PATH 完成 worker ready 握手；覆盖缺失、损坏、版本错配和自定义覆盖。
- 实际打包 worker 与原生文件 broker 的隔离测试完成读取、审批、拒绝、取消等闭环，不访问私人笔记或外部模型。
- 运行前端测试、构建、Rust 测试、文档与子模块检查，更新长期事实。

## 边界与取舍

继续使用 Pi 执行器与 Rust 文件权限层。Node 在构建机准备，普通用户安装应用时无需单独下载或全局安装依赖；运行时随应用升级。Windows / Linux 文件助理支持不在本次范围。macOS 产品仅支持 Apple Silicon，不分发 Intel / Universal 应用。

新增 Node 辅助程序增加安装包体积，并由维护者随应用维护补丁和签名。官方 Node 24.21.0 的 arm64 / x64 Mach-O 均要求 macOS 13.5，安装包同步声明该最低版本。Node fetch 的 HTTP 解析器依赖 WebAssembly，因此保留默认 V8 启动方式，并在 macOS hardened 签名中声明 `com.apple.security.cs.allow-jit`。Tauri 将该 entitlement 同时应用于宿主和辅助程序，需在后续 PR 明示并由维护者审核后发布。使用 Tauri 辅助程序打包，使未来正式签名覆盖该可执行文件；本次只做本地构建与验证，不发布应用或调整发布凭据。

## 证据与回执

- Node 24.21.0（官方 2026-09-07 发布）的 arm64 / x64 归档均下载并通过锁定 SHA-256 校验，完整 LICENSE 为 157,609 字节；目标二进制架构通过 `file` 核对。
- `npm test -- --maxWorkers=2`：222 文件 / 2,249 测试通过。初次与 Rust、TypeScript 编译并行的全量运行发生计时敏感测试超时；降低并发隔离复跑后全部通过。
- `npm run build`（私有运行时准备、TypeScript、Vite）通过；无系统 Node 升级，原 `/usr/local/bin/node` 仍为 22.15.0。
- 构建准备与资源分发 12 项聚焦测试通过，覆盖缓存离线复用、损坏下载拒绝、目标架构选择、许可证及实际 SDK 文本 / 工具 RPC。
- Rust 全量：207 通过 / 3 显式验收默认忽略。另行运行 `bundled_worker_native_files_approval_denial_and_cancel -- --ignored` 通过：真实 bundled SDK + loopback HTTP provider + 原生 broker 完成五个文件工具、审批、拒绝、取消；未指定 Node 覆盖。
- `npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 通过。
- 完整 release `.app` 已通过 Tauri 的 ad-hoc hardened 签名流程，辅助程序和宿主均参与签名；`codesign --verify --deep --strict` 通过，最终 Info.plist 的最低系统为 13.5，Node entitlements 只有 `com.apple.security.cs.allow-jit`。
- `check-installed-runtime.mjs` 将 `.app` 移出仓库、独立 HOME / 最小 PATH，15 项检查全部通过：默认私有运行时、忽略 PATH 假 Node / NODE_OPTIONS、重签后的 worker 与真实 HTTP、自定义 Node / Finder 配置、错误路径、旧 Node 22.15 拒绝、坏配置、缺失 / 错版本 / 损坏 sidecar、错误架构、损坏 / 缺失 worker；禁止系统或源码回退。
- 关键验收可通过仓库自检脚本和原生隔离测试复现。完整前端、Rust、构建和自检日志仅保存在本机临时 `/tmp/zpet-0039-*`，不视为持久证据。
- WebView 文案 QA：2026-09-17，`http://localhost:1420/?view=chat`，用实际 `mountPetChatApp` 注入内存 assistant capability 故障 fixture，不访问模型或私人资料。1100×760、820×620、560×420，DPR 1；document scrollWidth 分别为 1100 / 820 / 560，无横向溢出。故障提示、重新检查和输入框可见；560 宽待折叠动画结束后侧栏归零，无遮挡。使用当前 AI 设置入口核对 UI 风格。临时截图不入 Git。
- Tauri 2.10.1 重新签名 sidecar 会套用 app entitlements；空 entitlements hardened 重签会导致默认 JIT 失败，`--jitless` 虽可握手但实际 HTTP 失败。已增加最小 JIT entitlement，自检脚本固定覆盖重签后的真实 worker 握手和本地 HTTP 请求，不使用正式签名凭据。
- 本机为 Apple Silicon：已实测 arm64 签名后的 HTTP；Intel 归档、哈希、架构和系统最低版本已核对，这属于初期调研证据；维护者随后明确不支持 Intel，已移除 x64 锁项及构建路径，不再安排 Intel 实机验收。Node v24.21.0 V8 源码在 macOS arm64 / x64 均通过 `MAP_JIT` 分配 JS / WASM 代码内存，因此只声明 `allow-jit`，不预加更宽的 `allow-unsigned-executable-memory`。
- 官方事实来源：[Node 校验清单](https://nodejs.org/dist/v24.21.0/SHASUMS256.txt)、[Tauri signing](https://github.com&#47;tauri-apps&#47;tauri&#47;blob&#47;tauri-cli-v2.10.1&#47;crates&#47;tauri-bundler&#47;src&#47;bundle&#47;macos&#47;sign.rs)。

## 复现与收尾

```bash
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml bundled_worker_native_files_approval_denial_and_cancel -- --ignored
npm run tauri:build -- --bundles app --ci --config '{"bundle":{"macOS":{"signingIdentity":"-"}}}'
node ops/pi/check-installed-runtime.mjs --app "$PWD/src-tauri/target/release/bundle/macos/z-pet.app"
```

本机 final 打包复用了已验证的 `npm run build` 产物，附加 `build.beforeBuildCommand: ""` 避免重复前端构建。上述复现命令包含完整构建钩子。可选 `--node` / `--unsupported-node` 扩展覆盖验收，CI 默认不依赖机器安装任何版本的 Node 作为助理运行时。

2026-09-17 收尾：本任务的 macOS 私有运行时实现与本机独立验收完成。正式发行的权限审阅继续由 ZP-2026-0022 承接，必须明确最小 JIT entitlement 同时作用于宿主和 Node；不将本地 ad-hoc 签名等同于 Developer ID 公证。

2026-09-17 范围确认：维护者明确取消 Mac Intel 支持，已形成 ADR 0005，并同步构建入口、运行时锁、原生构建约束和产品说明；不会把 Intel 留作后续待办。

提交前复验：收窄 Apple Silicon 范围后，前端 222 文件 / 2,249 测试、Rust 207 测试、原生文件 broker 隔离验收、前端生产构建、文档检查和子模块检查全部通过。重新构建并 ad-hoc 签名的 `.app` 再次通过全部 15 项安装自检及签名校验；直接执行本次编译的 build script 验证 Intel 目标在 Tauri 构建前被明确拒绝。
