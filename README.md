# z-pet

一个使用 Vanilla TypeScript 构建的 Tauri 桌面宠物原型项目。

## 环境要求

- Node.js 20+
- Rust 工具链
- 当前平台所需的 Tauri 依赖环境

## 安装依赖

```bash
npm install
```

## 运行项目

### 仅预览前端页面

当你只想在浏览器中查看 Vite 页面效果时，使用下面的命令：

```bash
npm run dev
```

注意：`npm run dev` **只会启动 Vite 开发服务器**，不会自动进入 playground。

- 默认入口：`http://localhost:1420/`
- Playground 入口：`http://localhost:1420/?view=playground`
- 直达当前默认 demo：`http://localhost:1420/?view=playground&demo=gallery-image-detail-window`

也就是说，看到 `VITE ready` 只代表浏览器开发服务已经启动；是否进入 playground 取决于你打开的 URL。

### 运行 Tauri 桌面应用

正常进行本地开发时，使用下面的命令：

```bash
npm run tauri dev
```

`npm run tauri dev` 用来查看**真实桌面应用形态**；它和 playground 不重复：

- `npm run tauri dev`：看 Tauri 窗口、桌宠运行和壳层集成后的实际效果
- `npm run dev` + `?view=playground`：看隔离的临时 UI demo / 样式 / 小交互

## 本地打包

当前仓库已经提供按平台执行的本地打包命令：

### macOS

在 macOS 上运行：

```bash
npm run tauri:build:macos
```

该命令会通过 Tauri 生成 macOS `.app` 与 `.dmg` 产物。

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
