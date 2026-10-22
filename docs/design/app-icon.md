# Z-Pet 应用图标

## 文档目的

这份文档记录 z-pet 已应用的打包图标与系统托盘图标的视觉事实、资产职责和重建方式。它回答的是：

- 应用图标长什么样，由哪些资产构成。
- 哪个文件是图标源，哪个文件是打包输入。
- 改了图标之后怎么重新生成各平台产物。

它不负责：窗口与页面视觉规范（见 [ui-north-star.md](./ui-north-star.md)）、共享 token 与 primitive（见 [ui-governance.md](./ui-governance.md)）。

## 视觉事实

图标是「猫娘小电视」：宽屏比例的圆角电视机身、内外两道电视框、两只双层线条猫耳（替代天线）、一对实心椭圆「0」型眼睛和一张双 U 型猫嘴。整体借鉴 B 站电视图标的亲和轮廓，改用 z-pet 的克制深墨配色 `#292a32`。

机身只画线不填色，屏幕内部与双层耳内线之间的空隙都透出底板。应用图标以白色 squircle 底板承接该线稿；这一点与 Clash、Kimi Code 等参考图标一致，也是深色桌面上仍可辨识的前提。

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

`app-icon-1024.png` 由 `app-icon-source.svg` 按下述参数合成（脚本为一次性本地流程，未入库）：

- 用支持透明通道的 SVG 渲染器（`resvg`）把源 SVG 渲染为 1024 × 1024 RGBA。
- 按 alpha 包围盒裁剪出线稿本体（实测约 783 × 697）。
- 画布填 `#FFFFFF`，用超椭圆遮罩（指数 `5`，即 squircle 近似）抠出圆角底板。
- 线稿等比缩放后居中放入底板，长边占画布 `0.66`。

## 托盘字形

托盘不能直接复用应用图标。`platform/tray.rs` 在 macOS 上以 `icon_as_template(true)` 注册托盘，模板图只取 alpha 通道，而应用图标是一块满幅 squircle 底板——直接复用会在菜单栏画出一个实心圆角方块。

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
# 1. 平台产物：从已入库的打包输入重新生成
npx tauri icon src-tauri/icons/app-icon-1024.png
```

`tauri icon` 会重写上表中的平台产物，但不会删除目录内的其它文件，`app-icon-source.svg`、`app-icon-1024.png` 和 `tray-icon.png` 因此不受影响。它同时会新建本项目不使用的 `android/` 与 `ios/` 目录，重新生成后需要手动丢弃。

改动图形时，先改 `app-icon-source.svg`，再按「合成参数」一节重出 `app-icon-1024.png` 与 `tray-icon.png`，最后执行上面的命令。

## 相关记录

- 概念探索与未采用的方向保留在 [draft/app-icon-concepts](../draft/app-icon-concepts/README.md)。
- 托盘入口本身的职责边界见 [architecture/host-shell-windowing.done.md](../architecture/host-shell-windowing.done.md)。
