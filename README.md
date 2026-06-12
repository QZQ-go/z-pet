# z-pet

一个使用 Vanilla TypeScript 构建的 Tauri 桌面宠物原型项目。

当前产品目标是桌面端桌宠体验，不把移动端浏览器或移动端壳层作为正式兼容范围；浏览器入口只用于前端预览、playground 和开发期排查。

## 环境要求

- Node.js 20+
- Rust 工具链
- 当前平台所需的 Tauri 依赖环境

## 安装依赖

```bash
npm install
```

如果需要使用随仓库关联的素材处理工具链，clone 后还需要初始化子模块：

```bash
git submodule update --init --recursive
```

`tools/z-pet-tool` 是独立的桌宠素材生产工具子模块，用于后续承接 Banana Pro 出图后的批量抠图、缩放、PNG/WebP 导出等离线/作者期处理流程。它不是当前 Tauri 运行时依赖；主应用仍通过 asset store、套组图库和运行时图片解析边界消费已经安装好的素材。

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
