ID: ZP-2026-0171
Kind: maintenance
Priority: P1
Title: Pi SDK 升级至 1.5.2 并刷新桌宠模型目录
Created: 2026-11-19
Updated: 2026-11-19
Scope: pi-execution-layer, model-catalog
Related: ZP-2026-0128, ZP-2026-0129

# Pi SDK 升级至 1.5.2 并刷新桌宠模型目录

## 目标

将 `@earendil-works/pi-ai` 与 `@earendil-works/pi-agent-core` 从 1.3.0 升级到当前发布的 1.5.2，刷新随包的静态模型目录，并保持现有 provider、凭据、请求预算、工具授权、协议边界及旧用户模型配置语义。

## 验收标准

- npm 精确版本、锁文件、worker 资源 manifest、Rust SDK 检查、前端绑定和所有 worker 握手一致为 1.5.2。
- 运行时依赖审查表、npm integrity、实际 bundle、Pi 许可证及第三方 notice 与 1.5.2 的真实构建输入一致。
- 更新后的目录从 Pi 1.5.2 provider factory 生成；保留用户已有模型，不自动添加模型或改默认值。
- 用真实锁定 SDK 和确定性 fixture 回归普通文本、工具调用与参数拒绝、图片、Responses、取消、无工具请求、连接探测、无密钥路径及兼容 Chat Completions 历史行为。
- `npm test`、`npm run build`、`npm run docs:check`、Pi 资源测试和相关 Rust Pi transport / runtime 测试通过。
- 同步当前 Pi 执行层、provider integration 和运行时许可事实。不得触碰任务开始前已存在的角色资料与 playground 改动。

## 当前事实与风险

- 当前正式执行层使用 Pi AI / Agent Core 1.3.0，模型快照生成时间为 2026-10-15。
- Pi AI 1.5.0 将工具 schema 校验切换到 `pi-schema` JSON Schema 语义；1.5.1 调整 Chat Completions 在历史包含工具调用而当前无工具时的请求字段。必须用真实 SDK fixture 观察运行语义，不能只改版本号。
- Pi 1.5.2 增加和移除上游静态模型。目录仅是候选来源，用户连接的真实权限仍由现有连接与供应商决定。
- worker 运行时资源由 bundle 组成且 Native 精确校验 manifest 与握手版本。错误混用新旧文件会让 runtime preflight 失败。
- 回滚按整个已验收应用/worker 版本处理。用户配置与聊天数据格式不迁移。

## 实施步骤

1. 更新 SDK 和 lock，构建真实 worker，核对 Pi API / JSON Schema 行为及被打包的依赖变化。
2. 同步所有运行时版本事实、manifest / worker / native 握手、模型目录 revision 和运行时兼容测试。
3. 依据真实 bundle 更新依赖审批与完整许可材料，生成并审核上游差异记录。
4. 运行 Pi 专项、Rust 集成、全量测试、生产构建与文档门禁，回填长期架构文档和验收证据。

## 风险与回滚

此升级改变实际请求构造与工具参数校验实现，并替换应用内的 worker 资源。若任一支持路线失败，恢复整组 SDK、锁文件、bundle、manifest 与宿主校验的已验收提交；不得只回退某一个版本字段。该任务不执行签名、正式发布或 provider 账号付费验收。

## 验证与收尾记录（2026-11-19）

- `npm test -- --maxWorkers=4 --minWorkers=1`：**413 个文件通过，5,884 项通过，1 项跳过**。包括真实 Pi 1.5.2 bundle 的普通聊天、工具循环、工具调用 JSON 完整性、图片、Responses 与模型目录测试；另有显式 `requiresToolsWithToolHistory` fixture，确认设置项恢复历史请求中的 `tools: []`。
- `npm run build`：通过，构建 Pi 1.5.2、authoring resources、TypeScript 与 Vite 产物；保留既有大 chunk 提示。
- `npm run docs:check` 与 `git diff --check`：通过。仓库检查提示既有 ZP-2026-0161 `Updated` 日期已过 14 天复查提醒，该 warning 非本任务失败。
- Pi runtime / transport Rust 测试：`55 passed, 0 failed, 2 ignored`。桌面 assistant integration 补测为 `13 passed`。真实供应商 acceptance 需要 `ZPET_0158_REAL_PROVIDER_KEY`，本环境无此变量，相关用例没有执行。
- macOS Apple Silicon debug `.app` 已从本分支构建，使用 `--no-sign` 且未运行桌宠；已安装 runtime 检查 **15/15 通过**，覆盖 1.5.2 manifest、37 个运行时包、私有 Node 24.21.0、签名后的 sidecar 握手和本地 HTTP 请求。
- `npm audit` 报告开发依赖图中 8 个 advisories（1 moderate、5 high、2 critical），涉及当前未变更的 Vite、Vitest、markdown-it 及其传递依赖；本次没有执行依赖自动修复。
- `ops/pi/upstream-lock.json` 已更新为 Pi 1.5.2 bundle 与模型目录快照。目录生成时间为 `2026-11-10T12:05:37.628Z`，包含 43 个上游 provider 和 1,643 个 chat model。z-pet 绑定的 11 个 catalog providers 合计 550 个 chat model。此快照仅供候选展示，不代表账号可用性。
- 未执行 Windows 安装包实机验收、真实 provider 付费请求、正式签名、公证或发布。

SDK、资源清单、模型目录、上游锁和长期架构事实均已同步。用户配置格式与模型池成员没有迁移；目录新条目不会自动添加或设为默认。任务完成，整个版本/worker/宿主校验组按同一提交回退。
