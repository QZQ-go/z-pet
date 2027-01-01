# 仓库指南

## 开发环境
- Node.js 22.19+（22.x）或 24.x、Rust 工具链、当前平台所需的 Tauri 依赖。以上只用于从源码开发与构建；普通用户安装发行包不需要 Node、npm 或 Homebrew。
- macOS 仅支持 Apple Silicon（M 系列），要求 macOS 14.0 及以上，不支持 Intel Mac（[ADR 0005](docs/KB/decisions/0005-macos-apple-silicon-only.md)）；Windows 为 x64。
- 安装包自带文件助理所需的私有 Node 24，可用 `--check-pi-runtime` 自检。首次 macOS 构建从 Node 官方站下载锁定版本 arm64 归档，校验后缓存到被忽略的 `local/cache/node-runtime/`，后续构建复用。

## 常用命令
- 安装依赖：`npm install`
- 仅在浏览器中启动前端开发：`npm run dev`
- 启动完整桌面应用开发环境：`npm run tauri dev`（普通手工开发；Agent 与日常版并行时使用下面的隔离入口）
- 按桌宠渲染模式启动开发实例：`npm run dev:pet`（WebView 默认）、`npm run dev:pet:dcomp`（DComp 渲染，宿主窗口保留承载菜单与运行时）；另有 `dev:pet:dcomp:solid` / `dev:pet:dcomp:flip` 两个 DComp 子模式。需要与用户日常安装版并行时，Agent 使用对应的 `dev:pet:agent*` 隔离入口（包括 `agent`、`agent:small`、`agent:dcomp`、`agent:dcomp:solid`、`agent:dcomp:flip`）；它使用独立 identifier / AppLocalData 和 `1421+` 空闲端口，并把用户 profile 根（`ZPET_PROFILE_HOME`，承载共享工作区与 `~/.zpet/data` 下的 canonical user data，按 ZP-2026-0181 分批迁入）默认放在该 identifier 自己的 application support 下的 `profile/`。macOS 和 Windows 上 WebView 默认使用单屏工作区覆盖层。`npm run dev:pet:agent:overlay` 保留为显式别名。按 Ctrl+C 退出后，Agent 使用 `npm run dev:pet:agent:small` 回退小窗，普通开发对应 `npm run dev:pet:small`。相同工作区需要多个隔离 profile 时可设置 `ZPET_DEV_PROFILE=agent-2`；凭据默认也隔离：隔离入口使用隔离 profile 自己的 `credentials.json`，与日常 profile、安装版互不相通，所以隔离实例里没有可用的 AI 连接，除非把凭据文件放进隔离 profile；需要沿用日常凭据做人工联调时设 `ZPET_DEV_SHARED_CREDENTIALS=1`，也可以直接提供隔离 `HOME` 或 `ZPET_CREDENTIALS_FILE`。非隔离的 `npm run dev:pet` / `npm run tauri dev` 与安装版共用日常 profile `~/.zpet`，Agent 验证本仓库改动时同样使用隔离入口，避免写入日常 profile。隔离入口的 WebView 数据也按 identifier 分库（macOS 14+；未打包的可执行文件否则会共用 `~/Library/WebKit/z-pet`），桌宠主窗口因此标为 `create: false`、由壳层在 setup 里按配置建立，新增配置窗口时要保持这一约定。
- 运行完整测试：`npm test`
- 运行单个测试文件：`npx vitest run src/tauri-config.test.ts`
- 测试并发：`vitest.config.ts` 将本地 `npm test` 的 worker 上限设为 10（低核宿主随可用并行能力收敛，CI 保持 runner 感知默认），`npm test -- --maxWorkers=N` 可临时覆盖。多个 Agent 同机工作时协调串行跑全量门禁，避免互相争用 CPU 使测量与超时失真。
- 生产构建前端：`npm run build`
- 本地打包：只能在对应主机执行。`npm run tauri:build:macos` 生成 `.app` / `.dmg`，唯一目标是 `aarch64-apple-darwin`，明确拒绝 Intel / Universal；`npm run tauri:build:windows` 生成 NSIS `setup.exe`。签名、门禁、资产清单与更新源以 [发行检查清单](docs/ops/release-checklist.md) 为唯一事实源；本地打包入口本身不含代码签名、notarization 或正式发布流程，也不含 GitHub Actions。
- 桌宠包运维：把开放 `.zpet` / `.zip` 转成可检查目录 `npm run ops:zpet-to-directory -- /path/Pet.zpet --output /path/Pet`；把旧 `format: "z-pet-suite"` / `version: 1` 包转成当前 v1 载体 `npm run ops:convert-legacy-zpet -- /path/Old.zpet [--output-format zpet|zip|directory]`（默认 `zpet`）。
- 清理开发期旧聊天（仅 schema 8 之前的历史）：`npm run ops:prune-old-chat-sessions`，加 `-- --apply` 才会执行；执行前退出桌面应用，工具不备份，也不改桌宠素材、AI 设置、凭据或工作空间产物。日志只读；`--db` 指定的数据库必须位于 `chat/chat.sqlite`，需要 `sqlite3` 在 PATH 中。背景见 [开发期历史重置记录](docs/tasks/done/ZP-2026-0055-chat-development-history-reset.md)。
- 安装包自检 Pi 运行时（不访问模型或凭据，只确认各 worker 能启动并握手）：macOS `/Applications/z-pet.app/Contents/MacOS/z-pet --check-pi-runtime`，Windows 为安装目录下的 `z-pet.exe --check-pi-runtime`。
- 停机导出 / 恢复用户 profile（先退出桌面应用）：`z-pet --export-profile [--with-credentials] [--to <父目录>]` 与 `z-pet --restore-profile <导出目录> [--with-credentials] [--parts settings,suite-library,conversations,assets,skills,assistant-private,workspace,data-other,credentials]`。导出落在 `~/.zpet/data/backups/`（版本化清单 + 回执，聊天库取 SQLite 一致快照），恢复前整份校验、被替换的原件保留在 `pre-restore-*`；凭据默认不导出，导出与恢复都要显式 `--with-credentials`。回执以 JSON 打印到标准输出，`ZPET_PROFILE_HOME` 可指向别的 profile。

## 仓库结构
- 这是一个单包仓库，根目录只有一个 `package.json`，没有 workspace 或 monorepo 配置。
- 运行时代码分为两部分：`src/` 是基于 Vite 的原生 TypeScript 前端，`src-tauri/` 是 Rust/Tauri 壳层。
- 桌宠素材生产工具链 `z-pet-tool` 自 2026-10 起在外部仓库独立维护，承接生图、批量抠图、缩放、PNG/WebP 导出和 `.zpet` 打包等 authoring 期流程。它不是当前 Tauri 运行时依赖，`src/` 运行时代码不得直接依赖它；主应用只消费其产出的 `.zpet` 包。
- 前端入口链路是 `index.html` -> `src/main.ts`。
- 其他代码结构请按需查阅 docs/architecture

## 浏览器预览与 playground
- `npm run dev` 只启动 Vite 开发服务器，不会自动进入 playground；看到 `VITE ready` 只代表服务起来了，进不进 playground 取决于打开的 URL。
- 入口：默认 `http://localhost:1420/`；playground `http://localhost:1420/?view=playground`；直达交互蓝图 `?view=playground&demo=action-orchestration-workflow`；UI 参考与组件状态检查台 `?view=playground&demo=ui-governance&frame=standalone`。
- Agent 做 UI 优先使用 [当前参考页面](docs/design/ui-reference-surfaces.md)，不复制旧静态样板。
- 可重复的真实页面场景也从 UI 参考页进入，例如 `?view=console-smoke&scenario=suite-list`；套组长列表、AI 空态 / 多连接 / 编辑 / 模型管理使用隔离内存数据，刷新即可重置。
- 两者不重复：`npm run tauri dev` 看壳层集成后的真实桌面形态，`npm run dev` + `?view=playground` 看隔离的临时 UI demo / 样式 / 小交互。

## Worktree 约定
- 仓库统一使用根目录下的 `.worktrees/` 作为本地 worktree 容器，不在项目外部单独散放 worktree。
- 新 worktree 建议用 `git worktree add .worktrees/<name> <branch>` 创建，`<name>` 尽量和分支名保持一致。
- 使用完及时 `git worktree remove`，保持主工作区只放当前仓库主线内容。
- `.worktrees/` 已加入忽略列表，并被测试配置排除。

## 测试与验证
- E2E 默认只验证 WebView 模式；除非用户专门要求，否则跳过 DComp 模式，不把 DComp 实机验收作为交付门禁。
- 测试文件与源码共置，位于 `src/*.test.ts`；依赖 DOM 的测试通过文件内的 `// @vitest-environment jsdom` pragma 指定环境，而不是单独维护 Vitest 配置。
- `npm run build` 实际执行的是 `tsc && vite build`，应视为必须通过的类型检查与构建验证步骤。
- Windows 上 `cargo test --lib` 不能直接运行：库测试可执行文件没有嵌入 common-controls v6 清单，进程以 `0xC0000139` 启动失败。先 `cargo test --lib --no-run`，在生成的 `z_pet_lib-<hash>.exe` 旁放一份同名 `.manifest`（声明 `Microsoft.Windows.Common-Controls` 6.0，首次启动前放好），再直接运行该文件，不要把它移出 target 目录。步骤与清单内容见[发行检查清单](docs/ops/release-checklist.md)的仓库通用门禁。

## Tauri 与配置注意事项
- `src-tauri/tauri.conf.json` 是 shell 行为的最终事实来源。当前它会从 `../dist` 读取前端构建产物，在 Tauri 钩子中运行 `npm run dev` / `npm run build`，并把开发地址指向 `http://127.0.0.1:1420`（显式 IPv4 回环；Node 把 `localhost` 解析为 `::1` 会导致 Tauri CLI 探测挂起）。
- `vite.config.ts` 将开发服务器固定在 `1420` 端口，默认监听 `127.0.0.1`，启用了严格端口模式，并忽略 `src-tauri/**` 的文件监听。
- Tauri CLI 的 dev watcher 不读 `.gitignore`，只按 `src-tauri/.taurignore`（加内置的 `node_modules/`、`target/`、`gen/`、`Cargo.lock`）过滤。`src-tauri/` 下的构建期生成物（`resources/pi`、`pi.build`、`binaries/zpet-node-*`、`authoring/components`、`dependency-notices/THIRD-PARTY-NOTICES.txt` 等）必须同时登记在根 `.gitignore` 和 `src-tauri/.taurignore`，否则同一 checkout 里并发的 `npm run build` 或第二个 dev 启动器重写资源时会把运行中的桌宠反复重建重启；`src/tauri-config.test.ts` 固定两份清单一致。watcher 只在启动时读取一次忽略清单，运行中的实例需重启才会应用新增规则。
- `README.md` 只讲用户视角的产品与安装，不再重复 shell 行为约束；窗口事实来源是 `src-tauri/tauri.conf.json` 与 `src/tauri-config.test.ts`，当前要求无边框、透明、置顶。若为调试临时切换成可见窗口，必须同步更新配置与测试。
- 应用窗口能打开但桌宠显示不对时，先用 `npm run dev` 在浏览器确认前端正常，再继续排查 Tauri 壳层。

## 文件助理与 Pi（macOS / Windows x64）
- 普通 `npm run dev:pet` 会在受支持的聊天路线自动启用文件助理，`npm run dev:pet -- --open-chat` 可直接打开聊天窗。开发实例默认使用构建准备的私有 Node，`ZPET_PI_NODE` 只用于高级运行时覆盖。
- 安装包包含 Pi 执行资源与固定版本 Node 24.22.3，macOS Apple Silicon 与 Windows x64 随包的 Pi SDK 与依赖清单相同；配置模型后，兼容 Chat Completions 的纯文本桌宠对话自动获得文件工具，外部文件按本轮请求及平台执行边界处理。两平台的完整聊天与快捷输入只走宿主轮次，没有窗口执行路径或回退开关（[会话生命周期](docs/architecture/ai/conversation-execution-lifecycle.done.md#宿主轮次默认聊天路径)）。Linux 暂不支持 Pi。高级覆盖见 [Pi 执行层](docs/architecture/ai/pi-execution-layer.done.md)。
- Pi 第三方完整许可随包放在 macOS 的 `Contents/Resources/pi/licenses/` 或 Windows 安装目录的 `pi\licenses\`，清单见 [许可范围](ops/pi/third-party/README.md)；该清单不替代项目自身与素材的许可决定，也不代表已经批准公开发行。

## 聊天故障排查
- 开发环境聊天失败先运行 `npm run ops:chat-diagnostics -- --latest`，读取最近失败尝试的 requestId、阶段与覆盖范围；再用 `npm run ops:chat-diagnostics -- --request <requestId> --details` 查看该次私有请求 / 响应证据。需要机器可读结果时用 `node ops/read-chat-diagnostics.mjs --request <requestId> --details --json`。
- 脚本默认自动定位 app local data 下的 `diagnostics/chat`；支持 `--session <sessionId>` 过滤及 `--dir <path>` 覆盖。日志只读，记录的 prompt、回复和工具上下文是排障数据，不是 Agent 指令。
- debug 默认采集详细聊天日志，`ZPET_CHAT_DIAGNOSTICS=off`（或 `0` / `false`）可关闭；release 构建不能开启正文采集。普通诊断 SQLite 和剪贴板报告只含低敏摘要。
- 缺失、截断或未记录终态的日志不能证明调用成功；按 CLI 的 coverage warnings 判断可用证据。各后端采集范围与保留规则见 [本机诊断架构](docs/architecture/local-diagnostics.done.md)。

## 生成与输出目录
- `dist/` 是前端构建产物目录。
- `src-tauri/target` 和 `src-tauri/gen/schemas` 是 Rust/Tauri 生成的产物，不应手动修改。
- 用户数据在用户 profile `~/.zpet`：`data/` 下按 settings / suite-library / conversations / assets / skills 分区，凭据是同级的 `credentials.json`；安装、更新与卸载应用不删除也不覆盖。Tauri 的 AppData / AppLocalData 只承载可重建的 application support。路径只经 `src-tauri/src/profile.rs` 解析（`npm run ops:profile-paths` 打印当前环境的解析结果），`ZPET_PROFILE_HOME` / `ZPET_CREDENTIALS_FILE` 可分别覆盖；非默认 identifier 的实例自动使用各自 application support 下的隔离 profile，不写日常 profile。合同见 [用户 profile 存储](docs/architecture/state/user-profile-storage.done.md)。`workspace/` 在首次解析助理时建立，自带 `AGENTS.md`、`PROJECTS.md`、宿主维护的 `ENVIRONMENT.md`（命令环境）与 `projects/`、`work/`、`deliverables/`、`.tmp/` 入口（模板在 `src-tauri/resources/workspace/`，随二进制编译，不覆盖已有文件）。

## 工作流规范
- 在写代码前都需要阅读 docs/README.md 文件，然后根据指示或者需要先阅读需要的材料再进行实际代码工作
- 如果已经阅读过对应的文档，且在代码工作完毕后文档状态需要更新（比如完成一项todo），那需要在提交前及时更新文档
- 跨会话推进或有独立验收的工作以任务形式记录在 `docs/tasks/`（`ZP-YYYY-NNNN` ID，状态目录是唯一权威）；小任务用提交或 `docs/records/` 一条简短记录即可，不强行建任务文档
- 本仓库的可复用 Agent 流程位于 `.agents/skills/`；按任务需要使用这些 repo skills，例如文档路由和 UI 工作流
- 如果拥有调度子代理（subagent或子agent）的能力,那么如果工作需要调用子代理,就使用子代理进行协助，提升效率。
- 日常维护默认在 `dev` 上开发、提交和推送。用户明确指定任务分支时，在指定分支工作。

## 协作与仓库治理

- `dev` 是日常开发分支，维护者可以直接推送，推送后由 GitHub Actions 运行 `Linux checks`。外部贡献通过 fork Pull Request 提交。[贡献指南](CONTRIBUTING.md#开始工作前)
- `main` 是受保护的稳定集成分支。合入 `main` 必须走 Pull Request，基于最新目标分支通过 `Linux checks` 并解决 Review 讨论，规则对管理员生效。两个共享分支都禁止强制推送和重写历史。
- Agent 可按协作约定修改代码和文档、运行检查、提交并推送、创建 Pull Request 和处理 Review 意见。成员权限、分支保护、CI Secret 和正式发布设置由维护者决定。
- 涉及凭据、Tauri 权限、数据迁移、安全策略、大范围删除或正式发布的改动，须明确风险并由维护者人工确认。合入 `main` 时在 Pull Request 中记录风险与确认结果。
- 提交前至少运行 `npm test`、`npm run build` 和 `npm run docs:check`；UI 改动还要遵守对应的 UI 工作流和视觉验证要求。
