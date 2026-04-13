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

### 运行 Tauri 桌面应用

正常进行本地开发时，使用下面的命令：

```bash
npm run tauri dev
```

## 调试说明

- 当前 `tauri.conf.json` 使用的是**可见的开发窗口**（`transparent: false`、`decorations: true`），这样在 macOS 上调试桌宠会更方便。
- 等桌宠的核心行为稳定后，可以再把窗口切回透明桌宠配置。
- 如果应用窗口能够打开，但桌宠显示效果不对，建议先运行 `npm run dev`，在浏览器里确认前端页面正常，再继续排查 Tauri 壳层问题。

## 验证命令

```bash
npm test
npm run build
```

## 推荐 IDE 配置

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
