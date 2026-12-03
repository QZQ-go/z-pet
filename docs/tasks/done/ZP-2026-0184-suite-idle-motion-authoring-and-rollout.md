ID: ZP-2026-0184
Kind: feature
Title: 让砂金默认使用上下呼吸，并支持作者为其他套组选择静息动效
Created: 2026-11-28
Updated: 2026-11-30
Scope: 砂金·戏浪创作工程、WebView 桌宠、通用作者构包与应用内 Hatch
Related: ZP-2026-0173、ZP-2026-0177

# 让砂金默认使用上下呼吸，并支持作者为其他套组选择静息动效

## 当前交接摘要

任务已于 2026-11-30 验收关闭。砂金 Studio v0.7.5、乌尔比安通用构包 v0.1.1、z-pet-tool 0.3.2 与主应用 Hatch 作者字段链路均完成；离线实包回归与全量门禁在 2026-11-28 通过。2026-11-30 在日常 profile 的真实 WebView dev 实例完成实机验收：0.7.5 导入为「砂金·戏浪（1）」并切换为当前桌宠，用户确认上下呼吸默认生效、观感与动作交接正常。原候选包与 Studio 未提交分支在此前丢失，成品包已于 2026-11-30 从 v0.7.4 源确定性重建（SHA 见交付物一节）；制作 Skill 已补充帅气向成男角色默认上下呼吸的建议。

## 交付目标

首次导入新版「砂金·戏浪」，角色自然上下呼吸、始终站直。已经安装旧包的用户，可以在「桌宠套组 → 砂金卡片 → ⋯ → 静息动效 → 上下呼吸」立即体验，也能随时切回「呼吸轻摆」。其他角色由作者按立绘姿态选默认值，用户仍能逐套组调整。角色名和性别均不参与运行时判断。

## 已有基础（2026-11-28 核对）

| 已核对项 | 结论及对排期的影响 |
| --- | --- |
| 用户认可的效果 | 采用砂金同图评审的「去掉轻摆」。在标准 profile 中，4.8 秒完成一轮呼吸，最多上移 4 个逻辑像素、放大 1.8%，旋转始终为 0°。各平台和省电模式沿用各自的位移、缩放与刷新策略。三栏原型另有约 2.13 秒的「视频式起伏」，本轮使用前者。[样式解析](../../../src/runtime/pet-idle-motion-style.ts) · [平台参数](../../../src/runtime/pet-performance-profile.ts) |
| 应用实现 | 2026-11-27 的 `5085609a` 已进入应用 `dev`。主桌宠、聊天里的独立实例、套组卡片及卡片投影、蓝图和动作模板试演已消费套组样式。卡片菜单可就地保存。已有实现用同一张图和同一静息驱动，仅在无动作接管时改变基础静息。[运行时契约](../../architecture/runtime/pet-runtime.done.md) · [套组产品说明](../../product/桌宠套组产品说明.md) |
| 保存与兼容 | 本机复制、备份恢复和公开包 v3 导入导出已接通。新包写 `suite.idleMotionStyle = "vertical"`，缺省即轻摆；读入未知值也回落轻摆。沿用同一包格式，单独递增砂金作品版本。[包契约](../../architecture/assets/pet-suite-package-and-asset-store.done.md) · [偏好存储](../../architecture/state/preferences-state.done.md) |
| 砂金交付源 | 稳定作品 ID 是 `aventurine-waveflair`。Studio 远端 `aventurine-waveflair/v0.7.4` 指向 `07fc0e2f`，该标签的 manifest 与本机 0.7.4 成品清单一致，7 个资源逐项 SHA-256 相同，基线包 SHA-256 为 `7e608ace5d53ee49d0b60a7d3fd69f576b03af23bb10dc29c74a09ff907214e2`。本机已装套组与该包均缺省动效。本地 Studio 工作树只有 0.7.1，其中摸头、看手机、张望的动作配置与 0.7.4 有差异。开工从 0.7.4 标签或包含它的后继版本续作。 |
| 作者工具 | Studio 的 `scripts/build-pet.py` 直接封装创作清单，砂金可独立出包。另一条路径由 `z-pet-tool` 组装新清单；已升至组件 0.3.2（`3504e2c`），加入通用作者配置和 Hatch CLI 的静息样式输入。应用内 Hatch 也需把作者的选择送入构包配置。[作者管线](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md) · [组件锁](../../../ops/authoring/zpet-tool-v2.lock.json) |

建单时复跑了运行时、聊天、偏好、备份、包清单与套组卡片相关的 8 个测试文件，259 项通过。该基线之后的实包导入、作者输入到成品及应用回归证据见下方验收记录。

## 工作顺序与交付物

### 1. 做出砂金候选包（Studio，0.5–1 小时）

- [x] 以 Studio 标签 `aventurine-waveflair/v0.7.4`（`07fc0e2f97cc78a2d1ff31bde68652fea79fee45`）为源，制作 v0.7.5，保持套组 ID，设 `suite.idleMotionStyle: vertical` 并更新作品说明。
- [x] Studio 候选 `<Studio checkout>/exports/aventurine-waveflair-0.7.5.zpet`。2026-11-28 首轮产物（SHA-256 `8b898739…2965`）与其来源分支 `codex/zp-2026-0184-aventurine` 未提交，随后丢失；2026-11-30 从 v0.7.4 标签 `07fc0e2f` 确定性重建，现包 SHA-256 `71dc38b9616dcd343e59ecbf3914ef0a30b872a50690b5deaf1e5270a1c6084d`。复核确认相较 0.7.4，manifest 仅版本、说明、idleMotionStyle 三处差异，7 个资源 SHA-256 逐一相同；7 组、8 路由、persona/lore 与上下文回归通过（2026-11-28 首轮）。说明文字为重建时重写，与丢失原稿措辞可能有别，是两次整包 SHA 不同的唯一来源。Studio manifest 的 0.7.5 改动仍处于未提交状态，应尽快提交推送。

### 2. 让真实砂金通过 WebView 验收（主应用，1–2 小时，依赖 1）

- [x] 2026-11-30 实机验收完成：日常 profile 停止应用后经 `ops/import-zpet.mjs --apply` 导入重建的 0.7.5 包（套组 `suite-41ea32e9-1552-4ac3-a952-936ca05e67c5`，显示名「砂金·戏浪（1）」），重启 `npm run tauri dev` 并切换为当前桌宠，上下呼吸默认生效，用户确认观感与动作交接正常。省电/隐藏/边缘裁切的逐项人工观察未单独执行，由 2026-11-28 的 317 项聚焦回归与既有静态策略覆盖。
- [x] 新增非当前卡菜单定向选择、重新打开菜单勾选、动作回到垂直静息、升级/恢复样式和包导入导出字段回归。9 个相关文件共 317 项聚焦测试通过。实机省电/隐藏/边缘裁切仍需 WebView 人工观察。

### 3. 让作者构包时就能指定样式（作者工具 → 应用内构包，可与 1、2 并行）

- [x] z-pet-tool 提交 `3504e2c093eb8d7bd9380a4bcc105cf8686ff711`，版本 0.3.2。传统图片组、显式动作组和 Hatch 共享 manifest 写入逻辑；缺省/`sway` 省略字段，`vertical` 写入字段，非法值报 `idleMotionStyle` 字段错误。Python 全量测试 121 passed、3 skipped。提交尚未推送，`origin/master` 仍为 0.3.1。
- [x] 主应用锁定 0.3.2、提交 SHA 与白名单摘要，`npm run build:authoring` 通过。`pet_hatch_start.idleMotionStyle` 经 Node/Rust 校验、HostRequest、`zpet_request.json` 到原生 `authoring.json`，再由同一组件组包。缺省不写字段，非法值拒绝；作者 Skill 与架构文档已更新。[组件构建](../../../ops/build-authoring-components.mjs) · [原生构包](../../../src-tauri/src/commands/hatch_tasks/grsai.rs)
- [x] 乌尔比安隔离副本 suite ID `pet-dfa5a111`，来源 `ulpianus/v0.1.0` commit `3361aea515195adefa6127d272f5ca849c3abeea`，候选版本 0.1.1，`vertical`。包 `<Studio checkout>/exports/ulpianus_0.1.1.zpet`，SHA-256 `656177c9b035bc7c925d5b17b137ec5295c50bf0d3f1afada1779eb80d7145f9`。canonical 与独立作品检查通过；7 资源、7 组、7 路由、persona/profile 与资源哈希保持一致。

## 验收表

| 场景 | 通过条件 |
| --- | --- |
| 同图与动作交接 | 普通模式下用砂金同一 idle 图切换两种样式。「上下呼吸」保持可见起伏，整轮旋转为零；触发工作或点击动作后正常播放，结束回到所选静息，无残留倾斜、跳位或重复动画。 |
| 各表面与套组隔离 | 桌宠和已打开的聊天热切生效。修改非当前卡只影响那张卡；将主角色做 A → B → A 切换后各自保留选项。蓝图或动作模板预览静息时跟随所展示套组。 |
| 卡片与性能 | 同屏两种风格均能容纳最高点及摆角，人物边缘不裁切。滚出视口或隐藏窗口后卡片暂停，恢复可见后按原样式播放；省电或系统减少动态效果时卡片保持既有静态策略。若改 UI，按 [UI 验收约定](../../design/ui-agent-contract.md) 检查三档尺寸。 |
| 持久化与旧包 | 旧 0.7.4 首次导入默认轻摆，可手选上下呼吸。新包首次导入默认上下呼吸，可改回轻摆；切换、重启、导出再导入、备份恢复后保留实际所选值。未知字段值按缺省处理。 |
| 已装用户与回退 | 日常用户可就地切菜单。另在隔离副本验证一次显式整包升级与恢复，升级目标由选中的本机套组确定，恢复后取回旧包内容和原样式。普通导入创建新副本。参考[整包升级与恢复](../../KB/decisions/0012-suite-package-upgrade-recovery.md)。 |
| 作者成品 | Studio 砂金包与通用工具的第二角色包均经 canonical 校验和干净 profile 导入。记录作品版本、包 SHA-256、应用及工具版本、macOS WebView 观察结果；常规截图保留本机。 |

## 工期与收尾

砂金可试用约 **1.5–3 小时**。通用作者工具与应用内 Hatch 合计另需 **4–8 小时**。预留约 **1–2 小时** 做第二角色、全量检查与交接，按现有实现、素材可复用且无重大回归估算，全部约 **1–2 个工作日**。若上游工具需要修复，砂金仍可先通过 Studio 独立交付。

实机验收已于 2026-11-30 完成，任务移入 done。正式上架或随应用发版按既有发布流程另行安排。2026-11-30 经维护者确认完成两项上游补推：z-pet-tool 0.3.2 的原始未推送提交（`3504e2c`）在本机丢失，由主仓 vendor 副本逐字节重建为 `1f59cac1` + `524ff1a1` 并推送 `origin/master`，锁文件 `sourceCommit` 已改指重建提交（vendor 内容哈希不变）；Studio 的 0.7.5 manifest 与 README 以提交 `559257c` 发布并打附注标签 `aventurine-waveflair/v0.7.5`。Windows 实验性 DComp 有独立的上下位移实现，跟随 [DComp 路线](../deferred/ZP-2026-0006-dcomp-revival-roadmap.md)；本任务以 WebView 为验收范围。


## 本轮验收证据（2026-11-28）

- 实包离线 import/export smoke：0.7.4 缺省套组导入后样式仍缺省；砂金 0.7.5 与乌尔比安 0.1.1 导入后均为 `vertical`，再次导出并解析仍保留 `vertical`。临时回归文件未保留。
- 应用聚焦回归：8 个文件、317 项通过；覆盖菜单非当前套组选择、runtime 动作切换后恢复零旋转、包 manifest 合法字段、导入导出、升级恢复、Hatch 请求传递和作者组件锁。
- 主应用全量门禁：`npm test` 为 427 files / 6,138 passed / 2 skipped；`npm run build`、`npm run docs:check`、`npm run skills:check` 和 `git diff --check` 均通过。
- Rust：Hatch 样式创建与持久化测试通过；编译输出含原有 unused-mut、private-interface、dead-code warnings。
- 作者工具：`uv run pytest -q`，121 passed、3 skipped。
- 组件构建：`npm run build:authoring` 通过，锁定 assembler 0.3.2 / commit `3504e2c093eb8d7bd9380a4bcc105cf8686ff711`。
- 真实 Tauri WebView 的用户界面动画与性能观察未通过自动化入口完成，不能以离线 import/export 代替。

## 实机验收证据（2026-11-30）

- 日常 profile（`~/.zpet/data`）停止应用后经 `npm run ops:import-zpet -- --apply` 导入重建的 0.7.5 包：7 资源、6 槽、7 组、8 路由，canonical revision 323→324、资产索引 2063→2070，回执最终一致性检查通过；导入前备份在 `local/backups/2026-11-30-pre-headless-zpet-import`。读回 `suite-library/preferences.json` 确认新套组带 `idleMotionStyle: "vertical"`，激活套组未被导入改动。
- 重启 `npm run tauri dev` 后切换到「砂金·戏浪（1）」：首次以套组缺省进入上下呼吸；卡片 ⋯ → 静息动效可在两种样式间就地互切。用户确认观感与动作交接正常，任务据此移入 done。
- 制作 Skill（`zpet-character-production`）的 [互动设计](../../../.agents/skills/zpet-character-production/references/interaction-design.md) 新增「选静息动效样式」：帅气向成男角色建议默认上下呼吸，砂金 v0.7.5 为参照；`npm run skills:sync` 同步至应用资源后 `skills:check` 通过。
- 本次收尾门禁按常驻 dev 约定拆开执行（完整 `npm run build` 会经 `build:pi`/`build:authoring` 重写 `src-tauri/resources` 重启常驻实例，未整跑）：`npx tsc` 与 `npx vite build` 通过；`npm test` 433 文件 / 6192 通过 / 2 跳过；`npm run docs:check` 与 `npm run skills:check` 通过。
