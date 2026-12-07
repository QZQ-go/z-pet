ID: ZP-2026-0200
Kind: ops
Title: GitHub 源码公开与托管迁移
Owner: qzq
Created: 2026-12-06
Updated: 2026-12-06
Scope: source-hosting
Source: 维护者提出在 0.3.0 正式安装包发布后准备迁移

# GitHub 源码公开与托管迁移

## 当前交接摘要

维护者确认保留原始提交和发布 tag 并公开源码。GitHub 仓库现已公开，`main` 和 `dev` 的迁移检查通过。日常维护直接推送 `dev` 并触发 `Linux checks`，合入 `main` 继续通过 PR。原私有 Gitea 源码仓已带 GitHub 项目链接归档。尚余真实 fork PR 验证、干净环境的双平台原生构建和部分安装通知核对。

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
- 下一步从匿名公开克隆完成受控 macOS Apple Silicon 和 Windows x64 原生构建回执，并继续核对 Rust、NSIS 与 VC++ 的安装通知。上述验证不会撤销本次公开或改写历史；GitHub Release 双源和客户端更新迁移已随 [ZP-2026-0166](../deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md) 于 2026-12-07 搁置（deferred，重启触发条件见该任务）。
