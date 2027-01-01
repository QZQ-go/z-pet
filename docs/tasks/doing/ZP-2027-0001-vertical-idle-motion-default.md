ID: ZP-2027-0001
Kind: maintenance
Title: 统一在架桌宠和新制桌宠的上下呼吸默认值，保留轻摆选择
Created: 2027-01-01
Updated: 2027-01-01
Scope: 用户套组偏好、作者工具、应用内 Hatch、制作 Skill 与在架作品
Related: ZP-2026-0184、ZP-2026-0241

# 统一在架桌宠和新制桌宠的上下呼吸默认值，保留轻摆选择

## 当前交接摘要

维护者已确定要一次性处理在架作品，并让以后新制作的桌宠默认上下呼吸。内置小 Z 已由 [ZP-2026-0241](../done/ZP-2026-0241-builtin-xiaoz-idle-motion-choice.md) 完成，保留现有本机覆盖行为。2027-01-01 维护者已确认先改 z-pet 本机存储，显式保留 `sway` 与 `vertical`，发行包继续沿用兼容编码；当前应用已经支持 `vertical`，更新在架作品无需等新版应用发布。

2027-01-01 进展：第一步与第二步 B 已在代码层完成并通过各自测试，第二步 B 的 z-pet-tool 0.3.6 已推送。第二步 A 的 8 个候选包已在临时目录构建并通过 canonical 校验（证据见下文），**尚未改动 Studio 仓库的任何文件、标签或官网发行**。待维护者确认各作品的新版本号与在 Studio 的落地方式后，再按 Studio 流程提交、打标签和发布。

## 第一步 · z-pet 本机保存静息动效

现有 [PetIdleMotionStyle](../../../src/runtime/pet-idle-motion-style.ts) 已包含 `sway`，目前[写入](../../../src/state/pet-preferences-service-operations.ts)与[套组清洗](../../../src/suite/pet-suite-normalization.ts)会省略它。旧数据缺字段时无法还原当年的用户意图，继续播放轻摆，不批量改写已安装套组。

| 场景 | 已确认的行为 |
| --- | --- |
| 本机选择轻摆 | 保存 `sway`。旧记录缺字段时主动点选轻摆也要能写入，之后重复选择同值不重复提交。 |
| 本机选择上下呼吸 | 保存 `vertical`。重启、复制后保留选择。 |
| v3 / v4 包和使用包的备份 | 本轮沿用轻摆省略字段、上下呼吸写 `vertical` 的兼容编码。往返保证动效一致，无法保留轻摆是否手选的区别。需要跨包保留这层区别时再单独决定格式兼容策略。 |

建单实测用原包副本只替换该字段，经 [应用解析器](../../../ops/load-zpet-import-api.mjs) 读回。9 个 v3 包显式写 `sway` 都被清洗为缺失，含短片的 v4 样本显式写 `sway` 被拒绝，写 `vertical` 则解析和分页像素校验均通过。原因见 [v4 无损检查](../../../src/suite/pet-suite-clip-manifest.ts)。不要直接翻转运行时对缺字段的解释，也不要把制作端默认值套到旧包导入、备份恢复或本机导出。

- [x] 修改本机用户套组的写入与清洗逻辑，保存时按原始字段判断是否发生变化，运行时继续按生效动效展示。验证缺字段 → 手选轻摆 → 重启 → 再次选择轻摆，首次写入 `sway`，再次选择无需提交。
- [x] 核对[可移植套组](../../../src/suite/pet-suite-portable.ts)与本机复制路径，确保复制保留显式选择，导出和备份沿用上述兼容编码。用 v3 和 v4 样本验证往返。

第一步实现（2027-01-01）：[setSuiteIdleMotionStyle](../../../src/state/pet-preferences-service-operations.ts) 对用户套组改为比较原始字段并原样写入 `sway` / `vertical`（内置小 Z 分支仍按生效值比较、只写顶层覆盖）；[sanitizeSuite](../../../src/suite/pet-suite-normalization.ts) 改用 [sanitizePetIdleMotionStyle](../../../src/runtime/pet-idle-motion-style.ts)，只保留显式 `sway` / `vertical`，缺失与非法值仍为缺失、运行时回到轻摆。`cloneSuite` 已保留任意真值，`createPortableSuite`、包清单解析与备份 bundle 继续省略 `sway`。Rust 偏好存储不消费该字段，无需改动。

## 第二步 A · 一次性更新在架作品与作者工程

2027-01-01 核对[官网公开目录](https://pet.qzq.zone/api/v1/public/zpet/pets?page=1&page_size=100)中每个作品最新的已发布版本，按大小与 SHA-256 核实原包后读取清单。9 个当前包均为 v3。

| 处理 | 线上作品及核对版本 |
| --- | --- |
| 已有 `vertical`，跳过 | 砂金·戏浪 0.7.5 |
| 缺字段，准备新版 | 山团团 0.3.1、乌尔比安 0.1.0、鲸鱼娘 1.5.2、甘雨 0.1.2、流萤 0.3.1、香奈美 0.3.1、菲比啾比 0.3.0、佩丽卡 0.6.0 |

- [x] 开工时刷新清单，按稳定包 ID、版本和摘要定位发行基线。盘点时 6 个工程的当前版本领先官网。逐个比对，避免把未发行内容捎进动效更新。作者工程里的版本、标签和素材差异在 Studio 记录。
- [ ] 手写 `authoring/manifest.json` 改 `suite.idleMotionStyle`，组包配置 `authoring/pet.json` 改根级 `idleMotionStyle`，值均为 `"vertical"`。同步当前续作工程，避免下次构包回退。选用未占用的作品版本，保留稳定 ID、清单格式版本与历史发行。
- [x] 依 Studio 的作品说明构包，逐包运行 `node ops/zpet-canonical-validate.mjs <包路径>`。比对基线，除作品版本与静息动效外，核实动作、路由、人设、短片绑定及素材字节均不变。出现额外差异时单列给维护者确认。
- [ ] 交付候选清单，记录旧版、新版、大小、SHA-256 和校验结果。正式发布经维护者确认后按 Studio 流程执行，回读官网版本和下载摘要。保留原包与标签，发现异常停止后续上架，按原基线重出修正版。

第二步 A 进展（2027-01-01）：官网目录刷新后 9 个作品仍全部为 v3，版本与建单时一致，公开 API 不暴露包 ID 与下载地址，包 ID 以基线清单为准。候选包在 `/tmp/zp-2027-0001-candidates/` 临时目录构建（`build-pet.py` 为 Studio 脚本的字节副本；菲比啾比用 z-pet-tool 0.3.6 `zpet assemble`），**Studio 仓库的文件、提交与标签均未改动，也没有上传或发布**；临时目录可由下表基线重新生成。

| 作品 | 包 ID | 基线来源 | 官网版 → 候选版 | 候选大小 / SHA-256 | 核对 |
| --- | --- | --- | --- | --- | --- |
| 山团团 | `pet-165e071` | Studio HEAD `authoring/`（与标签 v0.3.1 一致） | 0.3.1 → 0.3.2 | 2367742 / `a24e73f7993a36f9ccd225c247b373443184b0dd410845041952f1e8c984afd5` | canonical 通过；15 素材逐字节相同；读回 `vertical` |
| 乌尔比安 | `pet-dfa5a111` | Studio HEAD `authoring/`（与标签 v0.1.0 一致） | 0.1.0 → 0.1.1 | 8218703 / `93201937ab09fe36f9bbf3673273a0a0d35f2b0361beaa840082c668b8f7823d` | 通过；7 素材相同；读回 `vertical` |
| 鲸鱼娘 | `whale-maid-yuanqi` | 标签 `whale-maid/v1.5.2`（`f08cb73`），HEAD 1.5.3 未发行 | 1.5.2 → 1.5.4 | 2739021 / `f555e835fcfcce7c8d4ada3fdc2262350b686de8f01e0e4a67b5635fecd7562e` | 通过；23 素材相同；读回 `vertical` |
| 甘雨 | `qzq.ganyu-sticker-17` | 官网原包 `archive-pending-nas/ganyu-sticker/…/甘雨-v0.1.2.zpet`（源不在 git） | 0.1.2 → 0.1.4 | 2550492 / `41b764177c2e4269b3592f3b77d170db8f3eb5108c7de3b34ae2521d38bcad51` | 通过；17 素材相同；读回 `vertical` |
| 流萤 | `qzq.q-liuying-green` | 官网原包 `…/流萤-v0.3.1.zpet`（源不在 git） | 0.3.1 → 0.3.3 | 2213506 / `efb28918a3eddb74cdc0e1cca6a34e96e746e363c3b4091da551a48bd5e879a0` | 通过；17 素材相同；读回 `vertical` |
| 香奈美 | `qzq.q-kanami-imagemax-pose20` | 官网原包 `…/香奈美-v0.3.1.zpet`（源不在 git） | 0.3.1 → 0.3.3 | 3681512 / `2ff1bd46f4be9eb657fe59b780c3f7f2cae32cf81361086dc3d1140843396f75` | 通过；20 素材相同；读回 `vertical` |
| 佩丽卡 | `qzq.perlica-cel` | 官网原包 v3 `…/佩丽卡-v0.6.0.zpet`（源不在 git；HEAD 已是 v4 0.8.2） | 0.6.0 → 0.6.2 | 13831276 / `1cabe41aaf075be16b2c5966184cd7107ae36c15938a634ffd323c2070b28da8` | 通过；24 素材相同；读回 `vertical` |
| 菲比啾比 | `phoebe-jiubi` | 标签 `phoebe-jiubi/v0.3.0`（`35e05ac`）的 `pet.json` + 素材，HEAD 0.6.0 未发行 | 0.3.0 → 0.3.1 | 1063243 / `9bf5c51535c221c51cc5e53c3fcb0e7f44a37d9460ac7df6e5090b826fba36fc` | 通过；11 素材相同；读回 `vertical` |

8 个原包的大小与 SHA-256 都与官网目录一致。每个候选的 `manifest.json` 与基线相比只有一个 hunk、两处字段（`metadata.version` 与新增的 `suite.idleMotionStyle`，后者统一放在 `suite` 首键、与砂金一致），`actionGroups`、`actionRoutes`、`aiPersona`、`galleryItems`、`interactionProfile` 等段落的文本逐字节相同，无 `clips`；全部重建一次 SHA 相同。候选比线上包略大是 Studio 构包脚本采用 stored 而非 deflate 的既有差异，与内容无关（Studio 自己的历史导出同样如此）。

**待维护者确认后再落地 Studio：**

1. 版本号：上表取官网线上版本的下一个未占用补丁号。鲸鱼娘 1.5.3、甘雨 0.1.3、流萤 0.3.2、香奈美 0.3.2、佩丽卡 0.6.1 已被未发行的作者线标签占用，所以候选分别为 1.5.4 / 0.1.4 / 0.3.3 / 0.3.3 / 0.6.2；这会让线上版本号高于作者线，作者线下次发行需取更高号。也可改为直接发行当前作者线 + 静息动效（会带上未发行内容：鲸鱼娘人设文案、菲比啾比 15 张新素材、甘雨 / 流萤 / 香奈美的 `feedback-thinking`、佩丽卡 v4 短片）。
2. 落地方式：`publish-pet.py` 只从标签 `<目录>/v<版本>` 构包且同版本不同字节会被官网拒绝。山团团、乌尔比安可直接在 `main` 改清单、提交并打标签；其余 6 个的官网基线不在 `main` 顶端，需要从基线提交（或从原包重建的 `authoring/` 目录）开一个只含本次改动的侧分支提交并打标签，不动 `main` 顶端的作者线。
3. 续作工程同步：给 6 个领先工程的当前清单也写入 `idleMotionStyle: "vertical"`，避免下次构包回退。已打标签的当前版本（如 `whale-maid/v1.5.3`、`perlica/v0.8.2`）若原地改清单会破坏标签与版本内容的对应，建议同时升一个补丁号；未打标签的可原地改。Studio 当前是活跃工作区（本次会话期间维护者提交了佩丽卡 0.8.2），落地前需确认不会与进行中的改动冲突。

## 第二步 B · 统一新制桌宠默认值

- [x] 在 `z-pet-tool` 共用组包入口将作者未指定动效时的输出定为 `vertical`，作者明确选择轻摆时按兼容规则省略包内字段，明确选择上下呼吸时写入 `vertical`，非法值报字段错误。覆盖图片键、显式动作组和 Hatch。手写清单模板也要主动写入默认值。
- [x] 对齐应用内[作者组件锁](../../../ops/authoring/zpet-tool-v2.lock.json)与随包实现，保留已有 v4 支持。核对 `pet_hatch_start` 参数说明、Rust 请求到作者配置的透传，以及 [制作 Skill](../../../.agents/skills/zpet-character-production/SKILL.md) 的互动设计与工具说明。按[同步流程](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md#制作知识与分发)更新分发副本。

第二步 B 实现（2027-01-01）：z-pet-tool 提交 `2417597985b0244be1f6598ef68116b5d27ae113`（0.3.6，已推送 `origin/master`，master 先快进到主仓已依赖的 0.3.5）。`build_v2_suite` 在 `idle_motion_style=None` 时取 `DEFAULT_IDLE_MOTION_STYLE = "vertical"`，显式 `sway` 仍省略字段；`assemble_run` 的三种输入（缺省 / `sway` / `vertical`）、显式动作组缺省与 Hatch 包构造器缺省均有测试，`uv run pytest -q` 为 133 passed / 5 skipped。主仓同步锁文件、vendor 副本、`NOTICE.md`、Rust 就绪检查常量与构建测试到 0.3.6，vendor 相对上游仍只带 ZP-2026-0231.6 的容量与翻牌入口本地补丁；`npm run build:authoring` 通过。

透传核对发现并修复一处会被默认值翻转暴露的问题：[reference.rs](../../../src-tauri/src/commands/hatch_tasks/reference.rs) 的 `read_hatch_create_request` 原先把显式 `"sway"` 映射为 `None`，请求清单与 `authoring.json` 都不带字段；默认值改为 `vertical` 后，作者明确选轻摆会被翻转成上下呼吸。现在两种显式值都持久化并透传到作者配置，缺省仍不写字段。**升级前已创建且显式选了轻摆的 Hatch 任务**，其请求里没有该字段，重新构包会得到上下呼吸；这是旧请求未持久化该选择的固有限制，不影响升级后新建的任务。`pet_hatch_start` 的工具说明与参数描述、制作 Skill 的 [互动设计](../../../.agents/skills/zpet-character-production/references/interaction-design.md)、[制作工具](../../../.agents/skills/zpet-character-production/references/tools-local.md)与 [Hatch 输入边界](../../../.agents/skills/zpet-character-production/references/tools-app.md) 已改为「缺省上下呼吸、显式 `sway` 轻摆」，`npm run skills:sync` 后 `skills:check` 通过。手写清单示例见[包契约](../../architecture/assets/pet-suite-package-and-asset-store.done.md#包格式边界)。

## 验收与收尾

- [ ] 逐项核销在架清单。新装更新包与默认构包均为上下呼吸，作者明确指定轻摆时仍为轻摆。未显式升级的已有套组保持原状，普通重复导入会新增副本。
- [x] 覆盖缺字段、两种显式值和非法值。验证本机切换与重载、复制、v3 / v4 导入导出、备份恢复、小 Z 本机覆盖隔离。用隔离 WebView 抽查桌面、聊天和套组预览，确认手选轻摆仍生效。
- [x] 记录作者工具测试、构包和验包回执。主仓库运行 `npm test`、`npm run build`、`npm run docs:check`。按最终实现回填[套组产品说明](../../product/桌宠套组产品说明.md)、[偏好存储](../../architecture/state/preferences-state.done.md)、[包契约](../../architecture/assets/pet-suite-package-and-asset-store.done.md)与[作者管线](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md)。

### 第一步与第二步 B 的验收证据（2027-01-01）

| 范围 | 证据 |
| --- | --- |
| 缺字段 → 手选轻摆 | `src/state/pet-preferences-service-operations.test.ts`：首次 `committed` 并写入 `sway`，再次 `unchanged`；重载后字段与生效值均为轻摆；复制后两份都带 `sway`；`vertical` → `sway` 同样显式写入。原有「切换、重载、复制」用例改为断言 `sway` 被保存。 |
| 清洗与非法值 | `src/state/pet-builtin-idle-motion.test.ts`：显式 `sway` 经 `sanitizePetPreferences` 保留；缺失与 `future-style` 清洗后都没有字段、生效值为轻摆，不会凭空造出选择。 |
| 包往返（兼容编码） | `src/suite/pet-suite-package-export.test.ts`：v3 纯图与 v4 内置模板各带显式 `sway` 导出，包内均无 `idleMotionStyle`，重新导入后字段缺失且解析为轻摆；`vertical` 往返由原有用例覆盖。`src/backup/backup-service.test.ts`：备份 bundle 省略 `sway`、恢复后仍播轻摆；`vertical` 原有用例不变。`src/suite/pet-suite-package-manifest.test.ts` 维持包解析对 `sway` / 未知值按缺失处理。 |
| 内置隔离 | 原有内置覆盖用例不变：内置分支仍只写顶层 `builtinIdleMotionOverride`，用户套组不受覆盖影响。 |
| UI 接线 | `http://127.0.0.1:1420/?view=console-smoke&scenario=suite-list`（ego 浏览器，1500×733，DPR 2，内存沙盒）：用户卡片菜单选「上下呼吸」预览为 `vertical`，选「呼吸轻摆」后勾选翻转、预览为 `sway`、焦点回到触发按钮，再次点轻摆为无副作用的关闭；四次打开菜单均完整位于视口内，页面溢出为 0。smoke 夹具的用户套组由内置模板克隆、初始即 `vertical`，缺字段写盘只在上述单元测试可见。桌面与聊天舞台的解析入口未改动，由 `preferences-snapshot.test.ts` 与 `pet-chat-companion-stage-lifecycle.test.ts` 覆盖；未在本机开隔离 Tauri 窗口做实机观察。 |
| 作者工具 | z-pet-tool：`uv run pytest -q` 133 passed / 5 skipped（新增缺省 / 显式 `sway` / 显式 `vertical` / 显式动作组缺省四个 assemble 用例，Hatch 包构造器用例新增缺省断言）。主仓：`npm run build:authoring` 与 `ops/build-authoring-components.test.mjs` 通过，`cargo test --lib authoring_component` 4 项通过（锁文件与 Rust 常量一致）。 |
| 透传 | `cargo test --lib idle_motion` 2 项通过（新增显式 `sway` 持久化断言），`cargo test --lib commands::assistant::app_tools` 62 项通过；`ops/pi/app-tools.test.mjs` 与 `src/assistant/assistant-app-tools.test.ts` 通过。 |
| 主仓门禁 | `npm test` 494 个文件、7213 passed / 2 skipped；`npx tsc --noEmit`、`npx vite build`、`npm run docs:check`（仅 ZP-2026-0200 的记录年龄提示）、`npm run skills:check`、`git diff --check` 通过。本机日常 `npm run tauri dev` 实例在运行，完整 `npm run build` 会经 `build:pi` 重写运行中的 `resources/pi`，沿用 ZP-2026-0184 的做法拆开执行。 |

长期文档已回填：[套组产品说明](../../product/桌宠套组产品说明.md)（显式保存与包编码）、[偏好存储](../../architecture/state/preferences-state.done.md)（按原始字段写入）、[包契约](../../architecture/assets/pet-suite-package-and-asset-store.done.md)（兼容编码、0.3.6 缺省与手写清单示例）与[作者管线](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md)（工具 0.3.6、共用缺省）。
