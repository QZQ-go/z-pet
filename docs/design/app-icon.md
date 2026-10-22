# Z-Pet 应用图标

## 文档目的

这份文档记录 z-pet 已应用的打包图标与系统托盘图标的视觉事实、资产职责和重建方式。它回答的是：

- 应用图标长什么样，由哪些资产构成。
- 哪个文件是图标源，哪个文件是打包输入。
- 改了图标之后怎么重新生成各平台产物。

它不负责：窗口与页面视觉规范（见 [ui-north-star.md](./ui-north-star.md)）、共享 token 与 primitive（见 [ui-governance.md](./ui-governance.md)）。

## 视觉事实

图标是「猫娘小电视」：宽屏比例的圆角电视机身、内外两道电视框、两只双层线条猫耳（替代天线）、一对实心椭圆「0」型眼睛和一张双 U 型猫嘴。整体借鉴 B 站电视图标的亲和轮廓，改用 z-pet 的克制深墨配色 `#292a32`。

机身只画线不填色，屏幕内部与双层耳内线之间的空隙都透出底板。应用图标以白色 squircle 底板承接该线稿；这一点与 Clash、Kimi Code 等参考图标一致，也是深色桌面上仍可辨识的前提。底板必须落在 macOS 图标网格里（1024 画布内只占 824，四边各留 100），满幅底板会让 Dock 里的观感比邻居大约 24%。

## 资产职责

全部位于 `src-tauri/icons/`：

| 文件 | 职责 |
| --- | --- |
| `app-icon-source.svg` | 图标美术源。单色线稿、透明背景，由 `T5` 生图稿描摹而来；改图形只改这里 |
| `app-icon-1024.png` | 白色 squircle 底板 + 居中线稿，`tauri icon` 的打包输入 |
| `tray-icon.png` | 系统托盘 / 菜单栏专用单色字形，44 × 44 透明 PNG |
| `icon.icns`、`icon.ico`、`icon.png`、`32x32.png`、`128x128.png`、`128x128@2x.png`、`Square*Logo.png`、`StoreLogo.png` | `tauri icon` 生成的平台产物，不手工编辑 |

`src-tauri/tauri.conf.json` 的 `bundle.icon` 继续引用上表中的平台产物，本轮没有增删条目。

## 合成参数

`app-icon-1024.png` 由 `ops/build-app-icon.mjs` 从 `app-icon-source.svg` 合成。脚本是纯 Node 实现，不依赖 resvg 或其它外部渲染器：

```bash
npm run ops:build-app-icon            # 写入 src-tauri/icons/app-icon-1024.png
npm run ops:build-app-icon -- --check # 只校验已入库产物，不写文件
```

- 线稿：解析源 SVG 的偶奇填充路径（当前 11 条子路径），按几何包围盒等比缩放，长边占画布 `0.66`，居中；颜色直接取源 SVG 的 `fill`。
- 底板：画布 `1024 × 1024`，白色 squircle 底板边长 `824`，四边各留 `100`。
- 圆角：超椭圆角，指数 `2.6`，跨度 `0.272 × 824 ≈ 224`。这组值是对 Apple 系统图标（Notes / Calculator / Music）实取圆角轮廓的最小二乘拟合，逐行平均偏差 0.95px。
- 抗锯齿：偶奇填充的扫描线光栅化，每像素行 16 条子扫描线。与 Chrome 对同一 SVG 的渲染相比，alpha 总量相差 0.03%、包围盒完全一致。

圆角用三个按底板边长归一的量验收，这样换尺寸也不会失效：

| 口径 | 系统图标实测 | 本图标 |
| --- | --- | --- |
| 圆角边缘起点（顶边实心起点 ÷ 边长） | 24.4% | 26.2% |
| 圆角对角切口（45° 实心起点距离 ÷ 边长） | 9.1% | 9.1% |
| 角区缺失面积（角部 0.4 × 边长方块内的透明占比） | 6.83% | 6.91% |

`ops/build-app-icon.test.mjs` 按上表与网格约束校验已入库的 `app-icon-1024.png`，并确认脚本重建出的像素与已入库产物逐字节一致。PNG 的 IDAT 压缩流取决于运行时 zlib 实现——Node 22 / 24 内嵌 Chromium fork 版（`1.3.x-motley`），与上游 zlib 1.2.12 对同一份扫描线给出的 deflate 字节不同——所以断言比较解码后的像素而不是文件字节。换一台机器重建得到不同字节、相同画面属正常，不需要因此重新提交产物。

## 托盘字形

托盘不能直接复用应用图标。`platform/tray.rs` 在 macOS 上以 `icon_as_template(true)` 注册托盘，模板图只取 alpha 通道，而应用图标是一块白色 squircle 底板（1024 画布内 824）——直接复用会在菜单栏画出一个实心圆角方块。

因此托盘另出 `tray-icon.png`，并相对美术源做两处简化：

- 去掉内层电视框（外框在小尺寸下会与内框并成灰带，反而更难读）。
- 保留双层猫耳、眼睛与猫嘴。

其余约束：

- `tray-icon.png` 为 44 × 44 透明 PNG。`tray-icon` crate 在 macOS 上把图标高度统一缩放到 18pt 并按比例算宽度，因此源图给到 44px 是为了覆盖 Retina 的 2 倍密度。
- 该字形只用于 macOS。Windows / Linux 的托盘不做模板化，直接沿用应用图标，在明暗任务栏上都保持对比度。

字形由 `app-icon-source.svg` 的全部子路径中保留 `0, 3, 4, 5, 6, 7, 8, 9, 10` 生成：丢掉 `1`（外框内轮廓）后外框变成实心块，丢掉 `2`（内层电视框）后不再有双框细节。源 SVG 是单个 `fill-rule="evenodd"` 路径，子路径顺序为：

| 序号 | 内容 | 序号 | 内容 |
| --- | --- | --- | --- |
| 0 | 外轮廓（含猫耳） | 6 | 右耳内线 |
| 1 | 外框内轮廓 | 7 | 左眼 |
| 2 | 内层电视框 | 8 | 右眼 |
| 3 | 屏幕镂空 | 9 | 左耳内层 |
| 4 | 猫嘴 | 10 | 右耳内层 |
| 5 | 左耳内线 | | |

## 重建方式

```bash
# 1. 打包输入：从美术源重出 app-icon-1024.png
npm run ops:build-app-icon

# 2. 平台产物：从打包输入重新生成
npx tauri icon src-tauri/icons/app-icon-1024.png
```

`tauri icon` 会重写上表中的平台产物，但不会删除目录内的其它文件，`app-icon-source.svg`、`app-icon-1024.png` 和 `tray-icon.png` 因此不受影响。它同时会新建本项目不使用的 `android/`、`ios/` 目录和 `64x64.png`，重新生成后需要手动丢弃。

改动图形时，先改 `app-icon-source.svg`，再执行上面两步。托盘字形仍是独立流程，参数见「托盘字形」一节，改动美术源时需要按同一节的子路径取舍重出 `tray-icon.png`。

## 相关记录

- 概念探索与未采用的方向保留在 [draft/app-icon-concepts](../draft/app-icon-concepts/README.md)。
- 托盘入口本身的职责边界见 [architecture/host-shell-windowing.done.md](../architecture/host-shell-windowing.done.md)。
