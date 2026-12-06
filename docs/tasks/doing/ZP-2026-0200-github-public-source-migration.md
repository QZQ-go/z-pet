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

维护者已审阅并确认先在 [QZQ-go/z-pet](https://github.com/QZQ-go/z-pet) 公开源码，保留原始历史和发布 tag。日常协作继续通过 Pull Request。发布基线与候选分支已复扫，迁移 PR 验证 GitHub CI 后合入 `main`。迁移阶段及签核见[源码迁移检查表](../../ops/public-source-migration-checklist.md)。

## 2026-12-06 基线与证据

- Gitea 的 `main` 和 `dev` 均为 `20fbc9ef4001f3b382751e95f5828376111e7a28`。拟迁移这两个分支及两个发布 tag。临时发版分支、候选分支和 Gitea PR 内部 refs 不在建议公开清单内。切换前须约定冻结窗口并复查 refs。
- `v0.3.0` 注释 tag 对象为 `cff9353ba22b4c509bb0e604ad56fad2a3ecebce`，指向同一基线。两个平台的 OSS 安装包匿名可读，资产元数据记录同一源码提交。`v0.2.4` 注释 tag 对象为 `cb92af6615f5c83b01cc113331dbbadbe68bce5e`，指向 `f52787070bf06851391f21f4ae791324992916d3`，OSS 发行索引中登记的旧资产构建提交为 `f260d50e`。
- 维护者确认将 stable 从 0.2.4 推进至 0.3.0。发布工具复用已上传的五个 OSS 资产，更新下载索引和 stable 清单。公网回读的清单 SHA-256 为 `8bef05ebcdcee081ac7c523c4afddee188c5e02f2db2c8d2482987a7d174aeec`，两个平台的公开更新包摘要和签名均通过复核，清单校验对 0.2.4 返回 `update-available`。脱敏执行回执见本机 `local/release/0.3.0-verification/stable-promotion-receipt.json`。
- Gitleaks 8.30.1 对上述四个 refs 和迁移分支执行普通补丁、逐父合并补丁和提交正文扫描。普通补丁 8 条、合并补丁 34 条命中均来自已审阅的测试夹具，提交正文 0 条命中。未发现 LFS 对象、Git notes 或当前子模块。当前文档已脱敏，原始历史保留。
- 脱敏补丁扫描输出和 refs 清单保存在本机 `local/history-scan/2026-12-06/`。迁移草稿相对发行基线的增量补丁扫描无凭据命中。
- 在本机用浅克隆 `969a69ed` 和空 npm 缓存通过 `npm ci`、`npm test`（6,425 通过，1 跳过）、`npm run build` 和 `npm run docs:check`。构建直连下载 Node.js 归档超时，经已有下载代理重试后通过锁定 SHA-256 校验及构建。npm audit 在源码锁文件中报告 Pi 及其传递依赖 minimatch 的两条高危记录，尚需评估修复范围。GitHub Actions 与原生双平台构建另行验证。
- 核对 0.3.0 macOS DMG 和 updater 包内的 81 份许可与通知，内容逐字节一致。两个平台已有的 11 份受版本控制的项目、素材和原生许可文件与 tag 相符。Windows 已确认 NSIS 3.11 和 `nsis-tauri-utils` 0.5.3，剩余原生依赖、安装器通知和 VC++ 再分发条款仍待逐项核对。第三方美术、应用图标、风铃镇生成和参考图的核对资料见[素材审计](../../material/reports/source-artwork-license-audit-2026-11-30.md)。

## 验收与切换

- 维护者于 2026-12-06 确认已完成审阅并授权按原提交与 tag 公开源码。安装包镜像和后续发行验收沿用现有任务。
- 验证 GitHub 托管 Linux PR 检查、干净克隆构建以及受控 macOS Apple Silicon 和 Windows x64 原生构建。维护者审阅并配置分支保护。
- 复核 GitHub 实际公开内容、Issue 和 PR 迁移范围、匿名克隆及链接。在约定的冻结窗口完成增量同步，将旧 Gitea 源码仓转为只读。
- 若公开前验证失败，保持 GitHub 私有和 Gitea 继续承载协作。源码切换期间通过 stable 清单和 OSS 资产的匿名读回监测旧客户端升级入口。GitHub 安装包镜像由 [ZP-2026-0166](../ready/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md) 验收。
