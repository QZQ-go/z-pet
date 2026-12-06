# 源码公开前素材与历史图标许可审计

2026-11-30 核查本地可见分支和 tag 的素材文件名，以 `8e4763a7` 为当前树基线。在已定位的初始化提交、素材变更和上游模板中核对文件内容与权利依据。

## 已确认的历史模板素材

### Tauri 初始化模板

提交 `ac69b474bbcaa55fc73a570a39c1000fca18b318` 在 `src/assets/` 首次加入 `tauri.svg`。提交 `72e60178b5b7485beb2c74d878630147a4e66c9d` 首次加入 `src-tauri/icons/` 下的 16 个平台图标，包括 `32x32.png`、`128x128.png`、`128x128@2x.png`、9 个 `Square*Logo.png`、`StoreLogo.png`、`icon.png`、`icon.icns` 与 `icon.ico`。按文件名比对 Git blob，16 个文件均与 create-tauri-app 提交 `5813af8d642c061fc049742895b21b44c24654e6` 的 `templates/_base_/src-tauri/icons/` 完全一致。前端的 `tauri.svg` 与同一提交的 `templates/_assets_/tauri.svg` 也完全一致。

create-tauri-app 将 Tauri 标志标记为 CC BY-NC-ND，署名 Daniel Thompson-Yvetot 与 Guillaume Chau，许可段未注明版本。Tauri 的商标指南要求发布应用时更换默认图标，并避免暗示官方认可。`72e3e5d7` 将这套默认图标替换为 z-pet 图标，`v0.2.4` 包含该替换提交。历史文件的分发仍须遵守署名、非商用、禁止分发改编版本及商标要求。源码归档可明确标注上游和历史用途，基于早期提交构建的安装包需要另行判断。

来源见 [create-tauri-app 许可段](https://github.com/tauri-apps/create-tauri-app/blob/5813af8d642c061fc049742895b21b44c24654e6/README.md#licenses)、[Tauri 商标指南](https://v2.tauri.app/about/trademark/) 和提交 `72e60178` 的 Git 历史。

### Vite 与 TypeScript 模板

提交 `ac69b474` 同时在 `src/assets/` 加入 `vite.svg` 和 `typescript.svg`，初始页面用它们标识所用技术。Vite SVG 同时与 create-tauri-app 的共用素材和 Vite 6.0.3 的 vanilla-ts 模板 SVG 完全一致。TypeScript SVG 与 create-tauri-app 的 vanilla-ts 模板完全一致，Vite 6.0.3 所用 TypeScript SVG 的 blob 不同。

Vite 6.0.3 将 `template-*` 文件及其生成副本置于 CC0 1.0。该许可第 4 节保留商标权。TypeScript 品牌页对应用或产品使用、改变图形和暗示背书均有限制。该历史 SVG 的原始版权授权仍需确认。

来源见 [Vite 6.0.3 模板许可](https://github.com/vitejs/vite/blob/v6.0.3/packages/create-vite/LICENSE)、[匹配的 Vite SVG](https://github.com/vitejs/vite/blob/v6.0.3/packages/create-vite/template-vanilla-ts/public/vite.svg)、[TypeScript 品牌指南](https://www.typescriptlang.org/branding/) 和 [匹配的 Tauri TypeScript 模板](https://github.com/tauri-apps/create-tauri-app/blob/5813af8d642c061fc049742895b21b44c24654e6/templates/template-vanilla-ts/src/assets/typescript.svg)。

## 当前素材和截图的来源边界

### 当前应用图标

当前 `src-tauri/icons/app-icon-source.svg`、`app-icon-1024.png`、`tray-icon.png` 及生成的平台产物来自 z-pet 在 2026-10 的图标工作。设计记录写明源图由 `T5-monitor-wide-solid-eyes.png` 生图稿描摹，整体轮廓借鉴 B 站电视图标。仓内资料没有给出生图服务、实际参考输入和相关授权。公开源码和继续随安装包使用之前，应核对参考输入与输出的使用权，以及作为 z-pet 标识使用的商标边界。

证据见 [应用图标事实](../../design/app-icon.md) 和 [图标概念记录](../../draft/app-icon-concepts/README.md)。

### README 和文档展示图

| 当前文件 | 已核实的画面 | 待核实的公开使用权 |
| --- | --- | --- |
| `docs/assets/readme-slogan.webp` | 六角色合成宣传图，含佩丽卡和鲸鱼娘 | 补齐画面中每个角色的实际素材来源和条款 |
| `docs/assets/readme-structure.webp`、`docs/assets/readme-pet-motion.webp` | 佩丽卡角色示例。`9bb3ec50` 更新为宣传图。`c6095bea` 的动效图使用佩丽卡 v0.6.1 包内素材 | 核实 README 宣传图和历史动图是否符合适用的二创指南 |
| `docs/assets/readme-chat.webp` | 鲸鱼娘及示例对话 | 核实 z-pet 图稿所用的原设计和参考稿，按适用许可补署名和改动说明 |
| `docs/assets/readme-desktop.webp`、`docs/assets/readme-quick-input.webp` | 小 Z 与手冲笔记宣传图。`c6095bea` 的两个版本均展示香奈美和湖景桌面壁纸 | 核对旧截图内香奈美立绘与壁纸的实际来源和公开分发许可 |
| `docs/assets/readme-qq-group.webp` | 维护者提供的 QQ 群二维码卡片裁剪图 | 核对卡片外观及可能保留的品牌素材范围 |

佩丽卡的生成历史记录了使用游戏内全身裁图做参考。GRYPHLINE 的《明日方舟：终末地》指南允许个人或未注册团体在规定的非营利活动范围内创作和公开分享，也对直接使用官方素材且缺乏原创性的作品设限。需核实 z-pet 的具体公开用途、适用地区和参考输入符合条件，以及需要另行授权的范围。[GRYPHLINE 二创指南](https://endfield.gryphline.com/en-us/news/4497) · [佩丽卡参考记录](../../records/2026/2026-11/2026-11-18.md)

ZipZipPipe 将其鲸鱼娘二创形象标为 CC BY-NC-SA 4.0，并注明原型来自上善无形。z-pet 的记录确认维护者已同意将鲸鱼娘用于宣传片，但未指明 README 图中所用参考稿与上述声明的对应关系。公开图像前需要核实素材链和涉及的品牌标志，并根据匹配的上游条款保留作者、源链接、改动说明和许可。[ZipZipPipe 形象许可声明](https://www.bilibili.com/opus/1247156596114456581) · [作者标注的原型及二创许可](https://www.bilibili.com/list/4168597?bvid=BV1Hxah6BEw4&oid=117341761311745) · [z-pet 宣传片记录](../../tasks/done/ZP-2026-0169-promo-relaunch.md)

目视核对 `ae2745c6` 引入的 `readme-hero.png` 和 `readme-working.png`，两者均展示小 Z。逐张核对 `cd67133d` 删除前保存的 10 张 `docs/development/ui-governance-screenshots/wave*-desktop.png`，画面均为 z-pet 界面，两张聊天画面含小 Z 头像。现行 README 展示图的制作记录与相关提交可用来回溯各版素材。[README 素材记录](../../records/2026/2026-11/2026-11-21.md)

### Windows 安装向导图

`src-tauri/windows/installer/sidebar.bmp` 使用小 Z 素材与背景合成，`header.bmp` 含当前应用图标和文字。两个画面均使用当前应用图标，图标的授权核对覆盖向导里的图形。小 Z 图像沿用角色素材许可。构建源是 `src-tauri/windows/installer/artwork.html`，产物由 `ops/build-installer-artwork.mjs` 生成。

证据见 [素材许可说明](../../../src/assets/LICENSE.md) 和 [安装向导记录](../../records/2026/2026-11/2026-11-24.md)。

## 未发现的仓内外部媒体

对本地可见 refs 执行 `git log --all --format= --name-only` 后按扩展名筛查，未发现提交到源码仓的字体文件、音视频、压缩素材包或 `.zpet` 包。当前样式使用系统字体栈。UI 使用 npm 依赖中的 Lucide 图标，相关许可证随依赖审计核对。旧外部 `tools/z-pet-tool` 子模块仅通过历史 gitlink 引用，外部仓库内容不由本仓库 Git 对象包含。

## 后续更新（2026-12-04）

`sidebar.bmp` 重出后只保留小 Z 立绘与渐变背景，不再含应用图标与「z-pet」字标。上文「两个画面均使用当前应用图标」此后只适用于 `header.bmp`，向导里需要做图标授权核对的图形随之收窄到页眉。见 [2026-12-04 记录](../../records/2026/2026-12/2026-12-04.md)。
