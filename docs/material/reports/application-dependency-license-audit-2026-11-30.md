# 应用依赖许可审计（2026-11-30）

以源码基线 `8e4763a78becd15930cabba18620aeb53a930778` 的锁文件为准，使用 Node 24.22.3、npm 11.19.1 和 Cargo 1.93.1 检查应用依赖。Pi/Node 运行时和受管 Python 的独立证据另见各自清单。当前调查覆盖 Git 源码依赖和构建输入，安装包结果以最终候选产物复验为准。[Pi/Node 清单](../../../ops/pi/third-party/README.md) · [受管 Python 记录](./managed-python-minimal-distribution-trial-2026-11-02.md)

## 公开源码

| 范围 | 锁定项 | 发现 |
| --- | ---: | --- |
| [`package-lock.json`](../../../package-lock.json) | 264 | 每个第三方包位置都有 `license` 字段。13 个位置没有 `dev` 标记，包含前端及其传递依赖。 |
| [`Cargo.lock`](../../../src-tauri/Cargo.lock) | 563 | 全部为 crates.io 注册表包，完整 `cargo metadata` 中均有 `license` 字段。 |
| 源码仓中已拷贝的第三方文件 | — | 本地 refs 未见已跟踪的 `node_modules/`、`dist/`、`.tgz` 或 `.crate` 依赖归档。项目另有固定的 vendored 创作组件，以及从 Tauri 导入的 Windows 安装脚本，均应随源码引用其许可。 |

`src-tauri/windows/installer.nsi` 文件头记录了 Tauri CLI 2.10.1 / tauri-bundler 2.8.1 的上游模板和本地修改。模板适用上游提供的 MIT 或 Apache-2.0，源码分发需随附所选许可的原文及版权声明。已核对该 tag 的 `LICENSE_MIT` 与 `@tauri-apps/api@2.12.2` 随包的 `LICENSE-MIT` 字节一致。生成安装包时还要核对 NSIS 自身和实际打入的插件。[当前安装脚本](../../../src-tauri/windows/installer.nsi) · [上游原始模板](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.10.1/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi) · [上游 MIT 文件](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.10.1/LICENSE_MIT)

## 前端及创作验证器

用 Vite 6.4.6 正常构建配置运行不落盘的 `build({ build: { write: false } })`，在 Rollup `generateBundle` 中枚举 JS 输出 chunk 中 `renderedLength > 0` 的 `modules`。结果有 12 个 npm 包，以及两个 Vite 实际写入产物的虚拟模块 `vite/modulepreload-polyfill.js` 与 `vite/preload-helper.js`。其中 `markdown-it` 传递引入的 `entities@4.5.0` 使用 BSD-2-Clause。再对创作验证器使用构建脚本的 esbuild 入口和参数，以 `outputs[*].inputs` 中正的 `bytesInOutput` 识别写入独立 `.mjs` 的 npm 模块，结果为 `fflate@0.8.3`。该输出另引用 Node 内置 `node:fs/promises`、`node:path` 和 `module`，Node 自身许可由相应运行时清单覆盖。[Vite 配置](../../../vite.config.ts) · [创作组件构建](../../../ops/build-authoring-components.mjs)

| 包或生成代码 | 锁定版本 | 可核对的许可原文 |
| --- | --- | --- |
| `@tauri-apps/api` | 2.12.2 | `LICENSE-MIT`。包同时提供 Apache-2.0 许可。 |
| `@tauri-apps/plugin-dialog` | 2.7.0 | npm 包含 `LICENSE.spdx`。完整 MIT 来自[发布源码的 LICENSE_MIT](https://github.com/tauri-apps/plugins-workspace/blob/d6a3898001a4bcc659e045f9501498751b77dbe6/LICENSE_MIT)。 |
| `@tauri-apps/plugin-opener`、`@tauri-apps/plugin-store` | 2.5.3、2.4.2 | npm 包均含 `LICENSE.spdx`。完整 MIT 来自[发布源码的 LICENSE_MIT](https://github.com/tauri-apps/plugins-workspace/blob/6e2e7e48c31898f101da53a45b04eb28e08b91eb/LICENSE_MIT)。 |
| `fflate`、`linkify-it`、`markdown-it`、`mdurl` | 0.8.3、5.0.2、14.3.3、2.0.0 | 各 npm 包的 `LICENSE`，均为 MIT。 |
| `entities`（`markdown-it` 的嵌套包） | 4.5.0 | `LICENSE`，BSD-2-Clause。 |
| `lucide` | 1.55.0 | `LICENSE` 含 Lucide ISC 和派生自 Feather 的 MIT 图标署名，需保留完整文件。 |
| `punycode.js`、`uc.micro` | 2.3.1、2.1.0 | npm 包的 `LICENSE-MIT.txt`、`LICENSE.txt`，均为 MIT。 |
| Vite 预加载代码 | 6.4.6 | npm 包 `LICENSE.md` 首节记录 Vite core MIT。 |

Tauri 插件版本的 npm `gitHead` 指向表中修订。两份上游 `LICENSE_MIT` 的 SHA-256 同为 `89ff9689dcf9dd53968785d05a26f7898bb169dbfcada8d032b3e68cf0d55607`，与 `@tauri-apps/api` 随包的 MIT 授权正文仅有结尾换行差异，可共用一份原文并逐项保留归属。

## Rust 原生依赖与安装器

按 `cargo tree --locked -e normal --target <triple> --prefix none --format '{p}|{l}'` 输出，以名称和版本去重并排除项目本身，得到 macOS Apple Silicon 306 个、Windows x64 301 个，两个目标合计 340 个。`normal` 解析图包含过程宏，并可能含编译后被优化移除的代码。发布时根据候选构建确认编译器生成代码、原生链接输入、安装器组件和最终资源。[Cargo 查询说明](https://doc.rust-lang.org/cargo/commands/cargo-tree.html)

- 两个平台的解析图均含以下五个 MPL-2.0 包。`cssparser-macros` 的过程宏在构建时运行，其代码模板会生成给 `cssparser` 使用的 Rust 代码，因此一并列出源档。分发包含 MPL 覆盖代码的二进制时，MPL 2.0 第 3.2 节要求向收件人说明如何及时取得对应的 MPL 源码。下列五份 crates.io 固定版本源档已下载并核对 `Cargo.lock` 的 SHA-256，适合作为未修改上游版本的源档入口。[MPL 2.0 条款](https://www.mozilla.org/en-US/MPL/2.0/#distribution-of-executable-form)

  | MPL 包 | 已核对源档 |
  | --- | --- |
  | `cssparser@0.37.0` | [crates.io 源档](https://static.crates.io/crates/cssparser/cssparser-0.37.0.crate) |
  | `cssparser-macros@0.7.1` | [crates.io 源档](https://static.crates.io/crates/cssparser-macros/cssparser-macros-0.7.1.crate) |
  | `dtoa-short@0.3.5` | [crates.io 源档](https://static.crates.io/crates/dtoa-short/dtoa-short-0.3.5.crate) |
  | `option-ext@0.2.0` | [crates.io 源档](https://static.crates.io/crates/option-ext/option-ext-0.2.0.crate) |
  | `selectors@0.38.0` | [crates.io 源档](https://static.crates.io/crates/selectors/selectors-0.38.0.crate) |

- `r-efi@5.3.0` 与 `r-efi@6.0.0` 在完整锁文件中提供 `MIT OR Apache-2.0 OR LGPL-2.1-or-later`，两份受支持平台的普通依赖图都未选入它们。`ring@0.17.14`、`brotli@9.0.0` 和 `dpi@0.1.2` 明确使用 `AND` 表达式，收录时保留同时适用的许可和上游声明。`ring` 源包还包含 `LICENSE-BoringSSL` 和 `LICENSE-other-bits`。`webpki-roots@1.0.7` 的根证书数据出现在两份图中，CDLA-Permissive-2.0 第 2.1 节要求再分发数据时带上协议原文。`rusqlite` 通过 `libsqlite3-sys@0.37.0` 编入 SQLite 3.51.3，分别记录 Rust 包 MIT 与 SQLite 公有领域声明。[CDLA-Permissive-2.0](https://cdla.dev/permissive-2-0/) · [SQLite 版权说明](https://www.sqlite.org/copyright.html)
- 在 340 个目标图包中，22 个没有 `license-file` 字段和 crate 根目录常见的 `LICENSE`、`COPYING`、`UNLICENSE`、`NOTICE`、`COPYRIGHT` 文件。它们集中在 `objc2` 系列（17 个）、`webview2-rs` 系列（3 个）、`alloc-stdlib` 和 `selectors`。`selectors` 在对应版本的源文件头声明 MPL 2.0，已列入随包源码索引。`alloc-stdlib` 与 `webview2-rs` 绑定在各自发布修订的仓库根目录有原文。`objc2` 上游的许可说明区分 MIT 与 Zlib、Apache-2.0、MIT 三选一的 crate，并说明绑定派生自 Apple SDK，复核时须纳入 Xcode 授权范围。`cargo-about` 可辅助生成归并报告，仍需复核这些例外和 `AND` 组合条款。[selectors 文件头](https://github.com/servo/stylo/blob/572ecba2d1600e7c3d490586692a209faf703baa/selectors/lib.rs) · [alloc-stdlib 上游许可](https://github.com/dropbox/rust-alloc-no-stdlib/blob/0a81fd6928ea3b33c8cd484aa4575d50ffb98012/LICENSE) · [WebView2 Rust 绑定上游许可](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE) · [objc2 许可说明](https://github.com/madsmtm/objc2/blob/8852b424193ca41602281b3d7540d7c8ed51e49a/LICENSE.md) · [cargo-about](https://github.com/EmbarkStudios/cargo-about)
- macOS 使用系统 WebKit。Windows 配置继承 Tauri 的 `downloadBootstrapper` 默认值，从微软下载 Evergreen WebView2。`webview2-com-sys@0.39.1` 源档自带 Microsoft `WebView2LoaderStatic.lib`，在 MSVC 目标配置静态链接。已将 crate 内的 Loader 与官方 NuGet SDK `1.0.3800.47` 的 `build/native/x64/WebView2LoaderStatic.lib` 逐字节核对，SHA-256 为 `89c6b872783b8f6c3cedbff618adb42082d455c615453ae10cfc753f1e8f25d8`。该 SDK 的 `LICENSE.txt` 是 Microsoft BSD-3-Clause（SHA-256 `0af8f1b807512aae39c2ac1aa4d0cae65cabecb6fd554b8439a5162a0d6eca55`），`NOTICE.txt` 的 SHA-256 为 `106423785c5b7eba0a8e61d1837f2132e9c828e20ad530f565d981c1df60dd90`，已原样收录。Windows 产物验收仍须确认 PE 链接与随包文件。[Tauri WebView2 安装方式](https://v2.tauri.app/distribute/windows-installer/#webview2-installation-options) · [绑定生成配置](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/crates/update-bindings/src/main.rs) · [Microsoft SDK 固定版本原包](https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3800.47/microsoft.web.webview2.1.0.3800.47.nupkg)

已写入五个 MPL 包的源码链接与许可全文、`webpki-roots` 的 CDLA-Permissive-2.0 全文和 Microsoft WebView2 Loader 的许可证与 notices。Tauri 将其随 `licenses/dependencies/` 打包。其余原生依赖与 NSIS 组件的完整许可和版权声明，以及两端候选产物的资源路径与随包复验，继续由迁移检查表跟踪。[原生依赖通知](../../../src-tauri/resources/dependency-notices/NATIVE-NOTICES.txt) · [源码迁移检查表](../../ops/public-source-migration-checklist.md)

## 复查命令

从仓库根目录执行。`cargo metadata` 会解出锁定 crate 的清单，首次使用需能访问 crates.io。创建的 JSON 含本机路径，保存在临时目录。

```sh
node --input-type=module -e '
import { readFileSync } from "node:fs";
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const dependencies = Object.entries(lock.packages).filter(([location]) => location);
console.log({
  total: dependencies.length,
  runtime: dependencies.filter(([, metadata]) => !metadata.dev).length,
  missing: dependencies.filter(([, metadata]) => !metadata.license),
});'

zpet_license_audit=$(mktemp -d)
cargo metadata --locked --format-version 1 --manifest-path src-tauri/Cargo.toml > "$zpet_license_audit/cargo.json"
node -e '
const packages = require(process.argv[1]).packages.filter(({ source }) => source);
console.log({ total: packages.length, missing: packages.filter(({ license }) => !license) });
' "$zpet_license_audit/cargo.json"

for target in aarch64-apple-darwin x86_64-pc-windows-msvc; do
  cargo tree --locked --manifest-path src-tauri/Cargo.toml -e normal \
    --target "$target" --prefix none --format '{p}|{l}' |
    sed -e '1d' -e 's/ (\*)$//' | sort -u > "$zpet_license_audit/$target.txt"
  wc -l < "$zpet_license_audit/$target.txt"
done
sort -u "$zpet_license_audit"/*-*.txt | wc -l
```
