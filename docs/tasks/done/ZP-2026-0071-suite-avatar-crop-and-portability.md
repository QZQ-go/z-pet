ID: ZP-2026-0071
Kind: feature
Priority: P1
Title: 套组独立头像、默认人设图裁切与可迁移存储
Owner: qzq
Created: 2026-09-23
Updated: 2026-09-26
Scope: suite, console-traits, assets, package, preferences, backup
Source: user-request（自定义套组误显示默认桌宠头像；要求缺失留空、裁切设定、随套组迁移）
Related: ZP-2026-0067、ZP-2026-0070

# 套组独立头像、默认人设图裁切与可迁移存储

## 当前交接摘要

2026-09-23：实现已完成，进入验收收尾。独立头像模型、缺失态展示、裁切成品生成、套组局部更新、资产迁移、分享包往返和 GC 引用统计均已接入；剩余检查记录在文末。

2026-09-25：修复验收发现的头像跨套组泄漏。根因不在展示 resolver，而在切换链路：`setActiveSuiteInPreferences` 用 `...targetSuite` 重派生顶层投影，但目标套组缺少可选字段（无 `avatar`）时旧顶层的 avatar 残留；下一次持久化经 `synchronizeSuiteLibraryInput` 把这个 stale 顶层值写回新激活的套组，表现为"无头像套组显示上一只桌宠刚设置的头像"。修复为切换时把 `avatar`、`aiPersona`、`actionGroupsV2`、`actionRoutes` 四个可选套组投影字段完全按目标套组重派生（缺失即从顶层移除），`createPetPreferencesSaveCandidate` 的跨套组合并路径同步修正。已污染的存量数据不会被代码自动清理，需要在对应套组属性页手动"清除头像"一次。同一泄漏对 `aiPersona` 的实例（所有导入套组人设变成"流萤"）与 `createPetPreferencesSaveCandidate` 输入侧残留漏洞由 [ZP-2026-0079](./ZP-2026-0079-suite-persona-projection-leak-repair.md) 修复并附本机数据修复记录。

同日修复导入套组裁切保存报错（WebKit `SecurityError: The operation is insecure`）：`avatar-crop-dialog` 的原图 `Image` 未设置 `crossOrigin`，导入套组的 idle 素材经 asset protocol（`asset://localhost`）提供时绘制 canvas 被跨域污染，`toDataURL` 抛错；默认模板套组的打包资源为同源所以此前可保存。修复为与 `native-pet-surface-spike` 一致的 `crossOrigin = "anonymous"` 加载。同一根因的两处静默退化一并修复：`pet-geometry.ts` 与 `pet-hit-test.ts` 的 `loadImage` 同样补上 `crossOrigin`（前者透明边界计算失败会回退按默认素材硬编码的 bounds，后者 alpha 命中测试失败会退化为整卡矩形命中、透明区点击穿透失效）；聊天附件与 gallery 上传的图片来源为 dataURL（同源），无需处理。

2026-09-25 第三次修复验收发现的"导出再导入后头像消失"：数据链路（manifest、包资产、导入重写、canonical 持久化、落盘重载、切换套组）经真实 `鲸鱼娘2.zpet` 逐段复现全部保留 avatar，本机 canonical 与磁盘 asset index 也同时含导入套组的头像资产；根因在运行时展示层——各窗口的 `installedAssetRegistry` 是启动时快照，套组导入 / 头像裁切保存新安装的资产不会进入该快照，而 `PetSuite.avatar` 只存稳定 assetRef、展示必须查 registry 解析（外观图有 `appearanceSources.src` 副本所以不受影响），于是属性页头像退化为"未设置"，直到重启。首次保存头像能立即显示是因为 traits-panel 用安装返回的 `asset.src` 直更草稿，掩盖了同一缺陷（切换套组后返回属性页同样会丢显示）。修复为统一机制：新增 `refreshInstalledAssetRegistry()`（asset-store 层，把磁盘 index 中新增、内存 registry 缺失的资产就地 `Object.assign` 合并，条目含 src / hitTestSrc / geometryMetadata），接入三处——suite-panel 导入保存成功后、traits-panel 头像保存成功后、preferences bootstrap 读取路径（`withInstalledAssetRefResolution` 每次 load / revision reload 先刷新 registry 再投影，覆盖其他窗口与空 registry 的全新安装）；空 registry 不再跳过 wrapper 包装。

2026-09-26：维护者在本机原生 WebView 完成剩余人工验收并确认整体通过，任务收尾迁入 `done/`；详见文末收尾记录。

直接问题位于 `src/console/persona.ts` 的 `resolvePetTraitsDisplayAvatarSrc()`：空头像曾被替换为 `createDefaultPetAiPersona()` 的小 Z 头像。当前 renderer 已改为只消费 suite avatar，legacy persona 字段只在迁移阶段读取。

本文的类型、交互细节和分步计划保留为设计依据；下面的实现事实描述当前代码。

## 已落地实现

- `PetSuite.avatar` / `PetPortableSuite.avatar` 使用独立的成品 asset ref、可选 source ref 和归一化 crop；sanitize、clone、portable projection、套组复制、删除和局部更新均保留元数据。
- 默认模板显式引用 `default-pet/avatar` system asset；普通套组和清除头像后的缺失态不会回退到默认小 Z。属性页、聊天 companion identity 和 bootstrap 共用 suite avatar resolver。
- 属性页的编辑头像入口固定使用当前桌宠默认人设的 `idle` 图片进入 1:1 Canvas 裁切窗口；暂不开放上传或更换图片。保存输出 256×256 PNG，保留 source/crop，取消和 Escape 不提交并归还焦点。默认图片无法读取时保留旧头像并报告失败。
- 旧 persona data URL 迁移为用户资产并写入 suite avatar；迁移成功清除 legacy 字段，失败保留可恢复值；已知默认资源仅在可确认的模板上下文映射为 system ref，未知 URL 不误删。
- 分享包 manifest、导出、导入、bundle 引用校验和备份携带头像及裁切源；导入将 package ref 重写为新的 user ref，缺失或非法引用拒绝安装。
- app data asset store 的引用统计包含头像成品和 source，套组删除、清除和复制不会误删仍被其他套组引用的资源。

## 目标与范围

1. 无头像就是缺失状态：属性页不渲染角色头像图片，保留“未设置”和“编辑头像”；聊天等展示面也不能补上另一只桌宠的头像。
2. 编辑入口直接打开裁切窗口，默认来源固定为当前桌宠默认人设的 `idle` 图片；暂不引入用户上传或更换来源的路径。
3. 头像使用独立的 suite-owned 数据结构和稳定资产引用；随套组切换、复制、分享包导入导出、应用备份恢复。
4. 保留已有自定义头像；兼容旧字段的迁移必须可重试，不把错误 fallback 固化为新头像。

本期不做自动识别人脸、AI 生成头像、批量裁切、云同步或素材工具链改造。套组列表封面、侧栏全身预览和动作素材继续各自表达原有含义，不统一替换成头像。

## 当前事实与代码入口

| 领域 | 已核对事实 | 入口 |
| --- | --- | --- |
| 控制台展示 | projection、persona renderer、companion identity 和 chat bootstrap 只解析 suite avatar；缺失保持空态 | `src/console/preferences-projection.ts`、`src/console/persona.ts`、`src/state/resolve-suite-avatar-src.ts` |
| 当前编辑 | 固定使用当前桌宠默认人设的 `idle` 图片进入 1:1 Canvas 裁切窗口，支持拖动、缩放、重置和键盘操作；暂不开放上传或更换来源 | `src/console/traits-panel.ts`、`src/styles/console-traits.css` |
| 其他展示面 | companion identity 与聊天 UI 使用共享 suite avatar resolver，不从 persona 补默认图 | `src/state/pet-suite-companion-identity.ts`、`src/chat/pet-chat-bootstrap.ts` |
| 持久化模型 | `PetSuite` / `PetPortableSuite` 使用独立 `avatar`；`PetAiPersona.identity.avatarSrc` 仅作为迁移输入 | `src/state/pet-preferences-types.ts`、`src/state/pet-suite-avatar.ts` |
| 迁移 | inline image migration 可安装旧 data URL，模板默认 URL 映射 system ref，未知值保留并记录可重试 violation | `src/state/pet-preferences-inline-image-migration.ts` |
| 分享包 | portable suite、manifest、export/import、bundle refs 和备份携带头像成品与裁切源，导入重写 package ref | `src/state/pet-preferences-suite-library.ts`、`src/suite/pet-suite-package-manifest.ts`、`src/suite/pet-suite-package-export.ts`、`src/suite/pet-suite-package-import.ts` |
| 资产回收 | 引用统计覆盖头像成品和 source，清除或删除仅回收无引用资产 | `src/asset-store/pet-app-data-asset-store.ts` |
| 运行时 registry 刷新 | 导入 / 裁切保存后与每次 preferences load 时，把磁盘 index 新增资产就地合并进窗口 registry，头像 assetRef 才能解析 | `src/asset-store/pet-app-data-asset-store.ts`（`refreshInstalledAssetRegistry`）、`src/state/pet-preferences-bootstrap.ts`、`src/console/suite-panel.ts`、`src/console/traits-panel.ts` |
| 备份 | 套组备份复用分享包，默认模板套组按内容比对决定是否省略；头像修改必须参与比较 | `src/backup/backup-suites.ts`、`src/backup/backup-service.ts` |

前序缺口见 [ZP-2026-0067](../done/ZP-2026-0067-preferences-app-data-persistence.md)；[ZP-2026-0070](../done/ZP-2026-0070-legacy-preferences-read-path-removal.md) 已删除 legacy preferences 自动读取路径，本任务不得为头像迁移重新引入该路径。

## 开发方案

### 1. 头像独立于 persona

在 `PetSuite` / `PetPortableSuite` 增加可选 `avatar`。建议类型如下，字段名在实现时与现有命名约定统一：

```ts
interface PetSuiteAvatar<TRef = SuiteAssetRef> {
  schemaVersion: 1;
  assetRef: TRef; // 已生成的方形头像成品
  source?: {
    assetRef: TRef; // 裁切时使用的原始静态图片
    crop: {
      x: number;
      y: number;
      width: number;
      height: number;
    };
  };
}
```

- 本机引用复用 `SuiteAssetRef`（`system` / `user`）；manifest 使用对应的 `PetSuitePackageAssetRef`（`system` / `package`），不能原样导出本机 user ref。
- `assetRef` 是唯一展示依据；`source` 用于再次编辑。当前编辑入口把当前桌宠默认人设的 `idle` asset ref 记录为稳定 source ref，暂不提供用户替换来源的路径。
- crop 坐标以未缩放原图为基准：x / width 相对原图宽度归一化，y / height 相对原图高度归一化。所有值有限，宽高为正，矩形不得越界；原图宽高为 W / H 时，`width * W` 与 `height * H` 应在像素舍入容差内相等。不能简单要求归一化后的 width 等于 height，否则竖图会裁错。
- 不持久化 CSS 位移、窗口尺寸、DPR、blob URL、data URL 或机器绝对路径。暂存画布和 object URL 仅属于编辑会话。
- 头像是可选值，缺失时不补默认角色。默认模板若需要内置头像，必须在 seed / reset 时显式写入稳定 system ref，并注册对应头像资产；清除后保持缺失，只有用户显式恢复默认才重新带回。
- 新头像写入和清除走独立 service 更新，不依赖 `setActiveSuitePersona`；编辑姓名、灵魂设定或记忆不得重写头像。所有展示面共享同一头像解析规则，URL 只是运行时投影。

### 2. 属性页与裁切窗口

| 状态 | 展示与操作 |
| --- | --- |
| 未设置头像 | 不创建带空 src 的 img；显示“未设置”和可直接点击的“编辑头像” |
| 已有头像 | 显示当前套组头像，提供“编辑头像”和清除操作；清除后回到缺失状态 |
| 首次编辑 | 读取当前桌宠默认人设的 `idle` 图片，打开固定 1:1 裁切框和成品预览 |
| 再次编辑 | 仅当 source ref 一致时恢复已保存的 crop；来源仍为当前桌宠默认人设的 `idle` 图片，不提供其他来源入口 |
| 默认图片不可用 | 保留原头像和编辑入口，在窗口内报告读取失败；不展示默认小 Z，也不提供上传或更换来源入口 |

裁切窗口复用控制台 dialog、按钮和焦点规范，参考 AI 设置的二级编辑表面。支持拖动、缩放、重置、取消、保存；缩放滑块和可聚焦裁切区域提供键盘调整，Escape 取消并归还焦点。透明图使用中性棋盘格辅助观察，但保存时保留透明通道。

输出固定为 256 × 256 PNG；像素尺寸为本期实现默认，不写进用户操作流程。来源与输出都复用现有尺寸、体积和图片解码校验，不在本任务扩大 portable package 图片类型白名单。图片上传与更换来源暂不开放，后续若恢复入口需单独补充产品决策。

保存顺序为：生成成品 → 将成品安装到 asset store（需要 app data 时）→ 通过 preferences service 提交目标 suite 的 avatar，并记录当前桌宠默认人设的 source ref → 用已提交快照刷新展示。取消不修改套组。保存失败保留旧值；新文件只有在确认未被其他套组引用时才能清理。

打开窗口时捕获 suiteId 和原 avatar；切换 / 删除套组后关闭编辑会话并使迟到的解码、安装结果失效，不能按保存时的 active suite 写到另一只桌宠。并发修改需通过现有 revision / 局部更新边界处理，不覆盖其他窗口的新值。source ref 指向裁切时的稳定图片，不能只是“永远读取最新 idle”的动态别名。

### 3. 旧头像兼容与迁移

迁移只处理正常载入的 canonical 数据，以及用户显式导入的旧包 / 恢复文件。复用现有迁移、资产安装和 preferences 提交边界；不扫描已退役的 localStorage origin，不写平行存储。

| 旧数据 | 目标行为 |
| --- | --- |
| 已有独立 avatar | 以新字段为准，不用 legacy avatarSrc 覆盖；显式清除也同时移除旧字段，防止下次加载复活 |
| avatarSrc 缺失 / 空值 | 不生成头像；新模板的显式 seed 与普通套组缺失分开处理 |
| 可解码自定义 data URL | 安装为用户资产，生成独立 avatar；成功持久化后移除旧 avatarSrc。必要时转换为支持的 PNG / WebP |
| 已知内置默认头像 | 只有能够确认来自默认模板的历史默认数据才映射到稳定 system ref；普通套组里的已知默认 fallback 不固化为头像 |
| 非模板中的其他显式自定义头像 | 保留并迁移，不能仅因“套组不是默认模板”就删除；识别规则须有正反例测试 |
| 未知相对 URL、不可读文件或非法图片 | 不猜测、不自动联网补图；保留可恢复旧数据并记录失败原因，展示缺失状态和重新设置入口 |

迁移必须幂等：失败不先清空 legacy 值，重试不重复安装同一头像；成功不长期双写 persona 和 avatar。旧构建哈希 URL 的识别只能基于明确可验证的别名或历史特征，不能删除所有 `/assets/` URL。

`PetAiPersona.identity.avatarSrc` 过渡期仅作为兼容输入，不再是新编辑、显示或导出的权威字段。迁移中的默认 persona 判定和模板备份比较要同步调整，避免仅移除 avatarSrc 就把默认人格误判为用户修改。

### 4. 分享包、备份与资源生命周期

- export 收集头像成品和裁切源；与 idle / 图库复用同一资产时去重。两类图片即使不在图库 membership 中，也属于套组的直接引用。
- manifest 新增可选 avatar；逐层同步 sanitize、bundle 引用验证、archive、目录 / zip / zpet 导入。user ref 必须转换为 package ref，导入安装后重写为新的本机 user ref；system ref 必须已注册。
- `trustImportedPersona` 只控制人格文本是否成为 system prompt；头像作为经图片校验的视觉数据独立导入。旧包的 avatarSrc 也应先提取并完成图片校验，再按原有规则处理 persona，不能顺带信任人格文本。
- 无 avatar 的旧包仍可导入，并得到缺失状态。manifest 新字段优先作为现有版本的可选扩展；评估旧客户端忽略字段导致再导出丢头像的情况并记录限制，若必须提升版本则同步版本校验、fixtures 和格式文档，不能静默更改兼容约定。
- 包中显式声明但缺失的头像资产、非法 package path 或无效 crop 按包校验失败处理，安装不能留下半成套组；本机已丢失头像文件时允许界面安全降级，但导出不能悄悄丢失已声明的头像。
- copy 深拷贝 avatar 元数据；可以共用不可变的底层图片，后续重裁生成新资产，不就地改写共享图片。
- GC 同时统计成品和 source；删除套组或清除头像后，只回收全库不再引用的图片。保存中资源应受现有事务 / 暂存策略保护，不能在提交 avatar 前被并发 GC 删除。
- 备份 / 恢复保留独立 avatar 与 source，默认模板的“仅修改或清除头像”也必须纳入备份，不能误判为可省略的原厂套组；恢复仍保留备份的人格记忆语义。

## 分步实施

1. **模型与状态**：独立类型、sanitize / clone / portable projection、service 局部更新、模板显式头像、共享展示解析。覆盖空值、清除、切换、复制与人格编辑互不覆盖。
2. **资产闭环**：头像安装、旧字段迁移、asset ref 解析、引用统计、GC、manifest、导入导出及备份。先打通往返能力，再让 UI 产生新数据。
3. **裁切交互**：独立窗口、当前桌宠默认人设图片来源、拖动与缩放、预览、保存取消、异步会话失效与错误处理；删除属性页通用默认头像 fallback。
4. **验收与长期文档**：完成以下矩阵，回填产品 / persona / suite / asset-store 的已实现事实，更新兼容限制，将本任务迁入 `verifying/` 或验收后 `done/`。

## 验收标准

- [x] 复现截图场景：自定义“鲸鱼娘”无头像时，属性页和聊天不显示小 Z；属性页保留可直接使用的编辑入口。
- [x] 当前桌宠默认人设竖图可裁为方形头像；保存后重启、切换套组、重新打开裁切窗口均保留成品和裁切位置，取消不写入。
- [x] 编辑入口始终使用当前桌宠默认人设的 `idle` 图片，不提供其他来源入口。默认图片缺失、透明图、尺寸极端和非法 crop 均有确定行为。
- [x] 清除头像后不回退、不在重新载入后复活；默认模板显式内置头像可用，清除也成立。
- [x] 复制后重裁或清除只影响副本；头像编辑不修改 persona 文本，persona 编辑不复写头像。
- [x] 编辑过程中切换 / 删除套组、图片解码迟到、资产安装失败、preferences 写入失败或并发更新，都不误写其他套组，不破坏原头像。
- [x] 旧 data URL 正确迁移，失败保留可恢复数据；重复迁移不生成重复资源，未知 URL 不被误识别为默认头像。
- [x] 导出到全新 asset store 再导入，成品、source、crop 一致，能继续编辑；关闭人格启用开关仍保留头像，且未启用的人格不会进入 prompt。
- [x] 无头像旧包兼容；包资产缺失、坏图片和越界引用拒绝安装，不残留半成套组；导出不含本机路径、data URL 或未转换的 user ref。
- [x] GC 不误删任何套组仍引用的头像或 source；所有引用释放后可清理。备份恢复覆盖自定义头像以及默认模板“只改头像 / 只清除头像”的情况。
- [x] `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过；若改动原生命令或校验，还需运行对应 Rust 测试。
- [x] 按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 在真实属性页验收 `1100×760`、`820×620`、`560×420`，控制台再核对正式最小档 `960×600`；记录 URL、DPR、溢出 / 遮挡、键盘焦点、空态和失败态。E2E 默认 WebView，不要求 DComp。
- [x] 至少完成一次原生 WebView 的头像保存、重启和跨包导入导出检查，证明 asset protocol / Canvas 解码路径可用；浏览器内存 driver 的往返测试不能替代文件落盘验收。

## 风险与回滚

主要风险是错误迁移旧头像、source 被 GC 误删、异步保存串套组，以及旧客户端忽略新 avatar 字段后再保存造成数据丢失。实现 PR 应明确数据迁移与兼容风险，并按仓库治理等待维护者人工确认。

迁移验证使用隔离 profile / fixture，不直接用私人套组作为破坏性样本。保留迁移前可恢复副本；成功提交前不删旧头像来源。若新 schema 已经落盘，单独回滚代码不等于数据回滚，应使用兼容版本或通过既有恢复流程恢复迁移前备份，防止旧 sanitizer 丢弃新字段后覆盖 canonical。

## 长期文档与验证记录

- [桌宠套组产品说明](../../product/桌宠套组产品说明.md)：头像缺失、裁切与分享预期。
- [套组 / Profile 边界](../../architecture/state/pet-suite-profile-boundary.done.md)：头像属于套组；本文承接独立模型开发。
- [AI Persona 边界](../../architecture/ai/ai-pet-persona.done.md)：legacy avatarSrc 与人格信任边界。
- [套组包 / Asset Store](../../architecture/assets/pet-suite-package-and-asset-store.done.md)：稳定引用、安装、分享与 GC。
- [Preferences](../../architecture/state/preferences-state.done.md)：canonical、revision 与迁移写入边界。
- [UI 参考表面](../../design/ui-reference-surfaces.md)、[控制台设计](../../design/control-console-ui-design.md)：复用现有表面和视觉验收规范。

2026-09-23 实现验收记录：`npm test -- --run` 通过（254 个文件、2754 项通过、1 项跳过）；头像迁移 / resolver / traits 聚焦测试 27 项通过；`npm run build` 通过。`npm run tauri dev` 已成功完成 Pi 资源构建、Vite 启动、Rust 编译并启动原生进程，随后正常停止。浏览器 QA 使用本地 `http://localhost:1420/?view=console-smoke&scenario=ai-edit&section=ai`，Ego snapshot 记录 `1100×760`、DPR 1、页面无滚动（`sx=0, sy=0, pw=1100, ph=760`）；该轮确认控制台二级表面可用，裁切窗口的键盘取消逻辑由聚焦测试覆盖。`npm run docs:index` 已更新任务索引。`npm run docs:check`、`npm run check:submodules`、`git diff --check` 均已通过；原生 WebView 的文件落盘往返（实际选择图片、重启、跨包导入导出）仍需在维护者本机执行一次。桌面自动化尝试因系统报告 Mac 当前锁定而无法接管原生窗口，因此任务保持 `verifying/`，不把这项人工门禁误记为已完成。

2026-09-25 泄漏修复验证：从维护者本机 canonical 数据确认鲸鱼娘套组被写入了与默认套组完全相同的 avatar（同一 user asset nonce 与 crop）， receipts 显示写入发生在切换套组的 app-field 提交内，与根因分析吻合。新增复现测试覆盖"A 套组有头像、B 套组无头像，切换后 B 保持无头像（含落盘重载）"与"目标套组自带头像时顶层正确重派生"两个方向；`npm test`（266 文件、2889 通过、1 跳过）、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 均通过。

2026-09-25 裁切 SecurityError 修复验证：改动仅 `avatar-crop-dialog.ts` 加载原图一处（`crossOrigin = "anonymous"`），traits / crop 聚焦测试 12 项通过；随后同根因的 `pet-geometry.ts` / `pet-hit-test.ts` `loadImage` 一并补上 crossOrigin，geometry / hit-test 聚焦测试 19 项通过；`npm test`（266 文件、2889 通过、1 跳过）、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 均通过。WKWebView 实机复现与原生 WebView 落盘验收仍需维护者本机执行一次（对导入套组 idle 裁切保存，并观察导入套组透明边界与点击穿透是否恢复）。

2026-09-25 导入头像消失修复验证：真实 `鲸鱼娘2.zpet` 解包确认 manifest 含 avatar 与 112KB 成品资产（导出侧无丢失）；临时复现测试跑通 archive 解析 → 导入 → save/load → 切换套组全链路 avatar 均保留（数据层无丢失），据此定位到运行时 registry 快照缺口。正式回归测试新增四处：`refreshInstalledAssetRegistry` 单测（合并缺失、幂等、坏路径回退 index src、index 读取失败静默、driver 形状收窄）、bootstrap 读取路径每次 load 刷新且空 registry 不跳过、suite-panel 导入后 registry 合并（断言条目含 resolve 后的 src）、traits-panel 裁切保存后 registry 合并；`npm test`（266 文件、2898 通过、1 跳过）、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 均通过。原生 WebView 的"设置头像 → 导出 → 导入 → 不重启查看新套组属性页 / 聊天头像"仍需维护者本机复验一次。

## 收尾记录

2026-09-26：维护者本机原生 WebView 人工验收通过，此前记录的全部待办人工门禁均已确认：头像保存 → 重启后成品与裁切位置保留；设置头像 → 导出 `.zpet` → 导入后不重启即可在新套组属性页 / 聊天看到头像（registry 刷新修复生效）；对导入套组执行 idle 裁切保存不再报 `SecurityError`，导入套组透明边界与点击穿透正常。验收矩阵全部勾选；三轮修复的自动化证据见上文验证记录。任务迁入 `done/`。

2026-10-18 产品行为变更（ZP-2026-0126）：头像成品与裁切源不再在套组图库中展示（数据层 membership、引用统计、导出与备份语义不变），图库来源筛选默认值从「用户资产」改为「全部图片」。实现见 `src/console/panels.ts` 的 `createSuiteScopedGalleryItems` 过滤与 `src/console/surface-state.ts` 默认值调整。
