# 图片读取 Windows x64 WebView 验收（2026-11-02）

## 结论与环境

ZP-2026-0159 剩余的 Windows x64 隔离 WebView 验收通过。直接看图、文本主模型委托视觉分析、外部图片授权与拒绝、受控附件引用、停止子请求，以及关闭后重开持久化均通过生产聊天控制器、原生 broker 和随包 Pi 执行链路验证。

| 项目 | 实测值 |
| --- | --- |
| 日期 | 2026-11-02，Asia/Shanghai |
| 系统 / 架构 | Windows `10.0.26300`，`win32` / `x64` |
| Node | `v24.19.0` |
| 渲染 / 执行 | WebView / Pi，隔离 debug 构建 |
| Provider | 仅 `127.0.0.1` loopback fixture，OpenAI Chat Completions |
| 基线提交 | `203252a56c4513650c24510ed3b4e6fccc8382da` |
| 工作树 | `workingTreeDirty: true`；包含本轮验收 runner 与路径比较修复，不能视为该提交的干净复现 |
| 通过运行 | `1793606377394`，报告生成时间 `2026-11-02T07:59:37.774Z` |
| 隔离身份 | `com.qzq.zpet.pi-responses-images-1793606377394` |

## 方法与结果

在仓库根目录运行：

```text
npm run ops:pi-images-webview-e2e
```

runner 使用锁定的本地 Tauri CLI，执行 `tauri build --debug --no-bundle --config <临时配置>`，随后依次启动 `pi-responses-images-run` 和 `pi-responses-images-reopen` 两个进程。二者共享本轮隔离数据，结束后扫描并清理；生产 `src-tauri/tauri.conf.json` 未被修改。

| 验收层 | 结果 | 含义 |
| --- | --- | --- |
| runner 外层 | 19/19 | 构建、图片哈希、源文件未变、隔离设置与凭据、扫描、清理均通过 |
| 首次运行 action | 32/32 | 进程、结果帧、15 次 fixture 请求、路由、像素与取消时序均通过 |
| 重开 action | 8/8 | 进程与结果完整，fixture 收到 0 次新生成请求 |
| 两个 action 合计 | 40/40 | 与外层检查分开统计 |
| renderer 内部首次运行 | 23/23 | 生产聊天 UI / 控制器与原生任务状态检查 |
| renderer 内部重开 | 28/28 | 六场景的回复、选模、操作与取消状态持久化检查 |

renderer 内部检查由 action 的 `result:checks-complete` 汇总验证，不再与上述 40 项相加宣称独立用例数。两个应用进程均退出码 0，输出完整且每进程只有一个有效终态结果帧。

fixture 共记录 15 次 `POST /v1/chat/completions`，全部带有效的合成验收凭据，没有查询参数。请求顺序与结果如下：

| 场景 | 请求数 | 观察到的事实 |
| --- | --- | --- |
| workspace 直接看图 | 2 | `pi-image-vision` 调用 `view_image`，第二轮收到真实图片，工具结果为 `viewed` |
| workspace 委托分析 | 3 | `pi-image-main` → 无工具的 `pi-image-vision` 子请求 → 同一文本主模型；仅视觉子请求带图片，主模型续答只含 `analyzed` 文本 |
| 外部图片授权 | 3 | 原生授权允许后完成分析；视觉子请求收到图片，主模型续答保持文本路线 |
| 外部图片拒绝 | 2 | 返回 `permission-denied`，没有视觉子请求 |
| 聊天附件引用 | 3 | 文本主模型收到受控引用而无内嵌像素；原生边界解析引用，视觉子请求收到附件图片，主模型收到分析结果 |
| 用户 Stop | 2 | 主模型触发分析后用户停止；原生任务为 `cancelled`，进行中的视觉子请求在应用退出前以 `client-aborted` 结束 |

workspace 样本为中文及空格路径 `验收 样本.png`，合成 PNG 尺寸 64×48，包含红圆、蓝方与 `ZP15` 字样。直接、委托、授权和取消四条路线的实际交付图片 SHA-256 均与源样本一致；附件路线的像素哈希与其独立附件样本一致。workspace 和外部样本文件在调用后均未改变。

重开后保留 6 个场景会话、合计 12 条消息；直接 / 委托 / 授权 / 拒绝 / 附件回复、模型选择、对应原生操作及取消状态均可恢复。重开没有新增会话、消息或生成请求。

隔离数据扫描记录 `complete: true`，扫描 42 个文件，`leakedPaths` 与 `unreadablePaths` 均为空。WebView2 与 Windows Microsoft 缓存按平台产物记录。报告和日志另扫描 9 个文件，完整且无合成凭据泄露。凭据文件本身按既有扫描合同排除；其余持久化位置未发现验收 token。外层 `storage:isolated-appdata-cleaned` 通过，本次成功运行的临时数据已清理。

## Windows 验收修复与此前失败记录

首次运行 `1793605512169` 在构建前被锁定的 `@tauri-apps/cli 2.10.1` 拒绝：其配置 schema 不认识 `app.appDirectoriesOverride`。当前 Rust 依赖支持该字段不代表旧 CLI 也能解析。最终方案保留每轮独立 identifier，移除不兼容配置，并在与被测应用相同的子进程环境下查询实际 Windows Known Folders；仅接受位于本轮临时 HOME 中的 `AppData/Roaming` 与 `AppData/Local`，创建和删除前校验拥有本轮 identifier 的直接子目录。未升级依赖，也未修改日常安装版身份或数据。

`1793605888110` 的失败停在隔离目录与预置 workspace 不一致，未产生 provider 请求。修复后的 `1793606180936` 已完成真实图片传输，但首次运行的外部文件操作路径断言失败；`1793606294017` 首次运行通过，重开时相同的外部路径断言仍失败。原因是 Rust 返回 Windows 扩展路径（`\\?\C:\…`），fixture 使用普通盘符路径。最终只在验收样本比较中去除盘符路径的扩展前缀并统一分隔符，同时覆盖首次运行与重开；原生文件授权和读取边界未放宽。

此前失败运行的旧临时数据清理曾被自动审批策略拒绝，返回原因为策略阻止，追加递归删除动作未执行；只读复核确认 3 个旧临时根仍留在本机。这些历史遗留不属于上述成功运行的清理结果，公共报告不记录私有完整路径。

收尾门禁也在Windows 验收主机完成：`npm test` 为 400 文件通过、1 文件跳过，5609 项通过、18 项跳过；`cargo test --lib` 为 639 通过、11 ignored；隔离构建钩子执行的 `npm run build`（包含类型检查）成功；`npm run docs:check` 和 `git diff --check` 通过。首次全量前端门禁发现发行计划测试错误使用 URL `.pathname`，产生 `C:\C:\...` 路径，已用 `fileURLToPath` 修复并完整复跑。日志留在本机 `local/e2e/0159-windows-gates/`；验收应用进程均已退出。

## 工件身份与证据保留

以下 SHA-256 固定本次验收所用的未提交源码快照及产物身份；文件哈希按本机实际字节计算。

| 对象 | SHA-256 |
| --- | --- |
| `ops/run-pi-images-webview-e2e.mjs` | `a2dcd00565c71b64eacd0d324911a6424f1c8105105c88c39532e1ff0a7ff09f` |
| `ops/run-pi-images-webview-e2e.test.mjs` | `f1483b03ecfd233a6247f35103d6b9ff6a4186d6c4b909f4a01c0d2ae16914f8` |
| `src/bootstrap/e2e-pi-images-chat.ts` | `aef6a4f218850026178c92488f826a0e0f57768119f2cd3d7b4d52f52471b19a` |
| `ops/pi-image-webview-fixture.mjs` | `4942c287e244ae7b73ba90f674942f389022e2981bb1a9b20b9793c33e8ff3e6` |
| debug `z-pet.exe` | `365ce3c588f265161a137f76e6b00c2bf9bd61dc4fc441db9d8114945a80370b` |
| `package-lock.json` | `a0a68cf1400a940c709ac5d94571b6dfbc606a9962b9bfe8e72c6b0e33860d9c` |
| `report.json` | `f1bc9c790f6d7d2756fa9d1248707b297ada435af29f5a6e0a7e1cffb5d73f2d` |
| `pi-responses-images-run.result.json` | `7f93f8d1ddf1c4bd5d6bbfbb9a19a6660f8b4a72789f5d73e209b56d4165c451` |
| `pi-responses-images-reopen.result.json` | `77b455e7455dacd5a24a70087bfde4f23b7b52dae3fc3d1d813a1e0dab60f18a` |
| workspace / 外部图片 | `5b8876a4eb48ce81de9ab41df17351d7265758d4aa201b82d6a4500a7fcde1b2` |
| 附件图片 | `4df4c8f9e48e7161ecbf5452aec491ddee022c9ba39de2a4fd882d1b96558d3d` |

原始报告、两个 action 的 JSON、构建和运行日志位于本机 `local/e2e/pi-images-webview/1793606377394/`，未提交 Git，也没有 CI artifact 或受控存储的长期副本；不承诺原始产物永久可用。该目录可按本机清理规则移除，本脱敏报告持久保留方法、身份和结论。复现时使用同一 runner 和锁文件重新生成合成样本与隔离数据。

## 覆盖限制

本轮为真实 WebView / Pi / 原生 broker 配合确定性 loopback 的集成验收，未调用付费服务。fixture 的视觉回答不能作为真实模型识别能力证据；DeepSeek 官方三条真实 provider 路线的独立证据见[真实 provider 验收报告](./pi-image-reading-deepseek-live-acceptance-2026-11-02.md)。

本轮未覆盖交互式原生文件选择器、DComp、Linux、安装器、正式发行或默认通道切换，也不替代它们各自的门禁。
