# z-pet

一个使用 Vanilla TypeScript 构建的 Tauri 桌面宠物原型项目。

当前产品目标是桌面端桌宠体验，不把移动端浏览器或移动端壳层作为正式兼容范围；浏览器入口只用于前端预览、playground 和开发期排查。

## 开发环境要求

- Node.js 22.19+（22.x）或 24.x
- Rust 工具链
- 当前平台所需的 Tauri 依赖环境

macOS 版仅支持 Apple Silicon（M 系列芯片），要求 macOS 13.5 及以上，不支持 Intel Mac。安装包自带文件助理所需的私有 Node 24，普通用户无需安装 Node、npm 或 Homebrew。上述环境要求仅用于从源码开发和构建；平台决策见 [ADR 0005](docs/KB/decisions/0005-macos-apple-silicon-only.md)。

## 安装依赖

```bash
npm install
```

桌宠素材生产工具链（生图调用、批量抠图、缩放、PNG/WebP 导出、`.zpet` 打包与校验等离线/作者期处理）维护在独立仓库 z-pet-tool 中，不随本仓库分发。它不是当前 Tauri 运行时依赖；主应用仍通过 asset store、套组图库和运行时图片解析边界消费已经安装好的素材。

## 开放桌宠包

主应用支持导入同一套开放桌宠包格式的三种载体：

- authoring directory：包含 `manifest.json`、`assets/` 和可选 `thumbnails/preview.webp` 的普通目录
- `.zip`：上述目录结构的标准 zip 分发形态
- `.zpet`：Z-Pet branded zip extension，也是主应用导出的默认后缀

三种载体导入时都会进入同一套 manifest、素材、preview 和 ref 校验，并在确认后创建新的本地套组；当前桌宠不会自动切换。格式心智和长期边界见 `docs/product/开放桌宠包格式.md` 与 `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`。

运维侧可以把现有开放 `.zpet` / `.zip` 转成可检查的目录形态：

```bash
npm run ops:zpet-to-directory -- /path/Pet.zpet --output /path/Pet
```

旧 `format: "z-pet-suite"` / `version: 1` 包可转换成当前开放 v1 的三种载体：

```bash
npm run ops:convert-legacy-zpet -- /path/OldPet.zpet
npm run ops:convert-legacy-zpet -- /path/OldPet.zpet --output-format zip --output /path/OldPet.v1.zip
npm run ops:convert-legacy-zpet -- /path/OldPet.zpet --output-format directory --output /path/OldPet
```

`--output-format` 支持 `zpet`、`zip` 和 `directory`，默认是 `zpet`。

## 运行项目

### 仅预览前端页面

当你只想在浏览器中查看 Vite 页面效果时，使用下面的命令：

```bash
npm run dev
```

注意：`npm run dev` **只会启动 Vite 开发服务器**，不会自动进入 playground。

- 默认入口：`http://localhost:1420/`
- Playground 入口：`http://localhost:1420/?view=playground`
- 直达交互蓝图：`http://localhost:1420/?view=playground&demo=action-orchestration-workflow`

UI 参考与组件状态检查台：`http://localhost:1420/?view=playground&demo=ui-governance&frame=standalone`。Agent 做 UI 优先使用 [当前参考页面](docs/design/ui-reference-surfaces.md)，不复制旧静态样板。

可重复的真实页面场景也从 UI 参考页进入，例如 `http://localhost:1420/?view=console-smoke&scenario=suite-list`。套组长列表、AI 空态 / 多连接 / 编辑 / 模型管理使用隔离内存数据，刷新即可重置；AI 测试与模型获取使用本地结果。

也就是说，看到 `VITE ready` 只代表浏览器开发服务已经启动；是否进入 playground 取决于你打开的 URL。

### 运行 Tauri 桌面应用

正常进行本地开发时，使用下面的命令：

```bash
npm run tauri dev
```

`npm run tauri dev` 用来查看**真实桌面应用形态**；它和 playground 不重复：

- `npm run tauri dev`：看 Tauri 窗口、桌宠运行和壳层集成后的实际效果
- `npm run dev` + `?view=playground`：看隔离的临时 UI demo / 样式 / 小交互

当桌面应用由 Agent 或 QA 占用，而你仍要使用已安装的日常版时，使用隔离开发入口：

```bash
npm run dev:pet:agent
```

它会使用独立的 Tauri `identifier`（因此单实例锁和 AppLocalData 都独立），并从 `1421` 起选择空闲 Vite 端口；不会占用 `com.qzq.zpet` 的日常实例。DComp 验证使用 `npm run dev:pet:agent:dcomp`，Pi 路线使用 `npm run dev:pet:agent:pi`。同一工作区需要多个隔离 profile 时可设置 `ZPET_DEV_PROFILE=agent-2`；AI 凭据仍默认读取当前用户的 `~/.zpet/credentials.json`，需要完全隔离凭据时再额外提供隔离 `HOME`。

### 文件助理与 Pi 执行器（macOS）

普通 `npm run dev:pet` 会在受支持的聊天路线自动启用文件助理。开发启动 `npm run dev:pet:pi -- --open-chat` 可显式选择 Pi；两种方式默认均使用构建钩子准备的私有 Node。`ZPET_PI_NODE` 仅用于高级运行时覆盖。

安装后的应用包含 Pi 执行资源和固定版本 Node 24.21.0；配置模型后，兼容 Chat Completions 的纯文本桌宠对话自动获得文件工具，外部文件按现有工作权限授权。无需创建运行时配置文件；高级覆盖和显式 native 回滚见 [Pi 配置说明](docs/architecture/ai/pi-execution-layer.done.md)。Windows / Linux 暂不启用 Pi。

安装包可独立自检，不访问模型或凭据：

```bash
/Applications/z-pet.app/Contents/MacOS/z-pet --check-pi-runtime
```

Pi 第三方完整许可随包放在 `Contents/Resources/pi/licenses/`，清单见 [许可范围](ops/pi/third-party/README.md)。这份清单不替代项目自身和素材的许可决定，也不代表已经批准公开发行。

## 本地打包

当前仓库已经提供按平台执行的本地打包命令：

### macOS

在 macOS 上运行：

```bash
npm run tauri:build:macos
```

该命令会通过 Tauri 生成 macOS `.app` 与 `.dmg` 产物。

首次构建从 Node 官方站下载锁定版本的 arm64 归档，校验后缓存到忽略的 `local/cache/node-runtime/`；后续构建可复用通过校验的缓存。Node 辅助程序和完整许可随应用分发，用户首次启动无需下载运行环境。macOS 唯一支持目标为 `aarch64-apple-darwin`；构建明确拒绝 Intel / Universal，不维护相应安装包或验收。

### Windows

在 Windows 上运行：

```bash
npm run tauri:build:windows
```

该命令会通过 Tauri 生成 NSIS `setup.exe` 安装包。

### 当前范围说明

- macOS 打包需要在 macOS 主机上执行。
- Windows 打包需要在 Windows 主机上执行。
- 当前这一步只落地本地打包入口，不包含 GitHub Actions。
- 当前这一步也不包含代码签名、notarization 或正式发布流程。

## 调试说明

- 当前 `tauri.conf.json` 与测试约束的是**透明、无边框、置顶**的桌宠窗口（`transparent: true`、`decorations: false`、`alwaysOnTop: true`）。
- 如果后续为了调试临时切换成可见窗口，需要同步更新对应配置与测试。
- 如果应用窗口能够打开，但桌宠显示效果不对，建议先运行 `npm run dev`，在浏览器里确认前端页面正常，再继续排查 Tauri 壳层问题。

## 验证命令

```bash
npm test
npm run build
```

## 许可证

- 代码与文档：MIT，见 [LICENSE](LICENSE)。
- 角色美术素材（`src/assets/` 下的小Z、Q小舞等 `pet-*.webp`）：CC BY-NC-SA 4.0，见 [src/assets/LICENSE.md](src/assets/LICENSE.md)。

决策记录见 [ADR 0002](docs/KB/decisions/0002-project-and-asset-licenses.md)。

### 清理开发期旧聊天

首次升级到聊天 schema v8 会一次性清空此前会话、聊天附件与旧迁移备份；新建会话随后正常保存，不再提供归档或旧版本入口。单独运维清理可用：

```bash
npm run ops:prune-old-chat-sessions
npm run ops:prune-old-chat-sessions -- --apply
npm run ops:prune-old-chat-sessions -- --db /path/to/chat/chat.sqlite --apply
```

需要 `sqlite3` 在 PATH 中。默认只输出删除范围和数量；`--apply` 执行前退出桌面应用。工具只删除 schema 8 之前的聊天历史，或完成已标记的中断清理；不删除正常 v8 新会话，不备份，不改桌宠素材、AI 设置、凭据或工作空间产物。指定数据库必须位于 `chat/chat.sqlite`，升级版本仍由应用处理。对应 [开发期历史重置记录](docs/tasks/done/ZP-2026-0055-chat-development-history-reset.md)。
