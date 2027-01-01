# Pet Suite Package / Asset Store

> Product-Decision: [应用内置小 Z 与可编辑副本分离](../../KB/decisions/0020-app-owned-default-xiaoz.md) · [ZP-2026-0238](../../tasks/done/ZP-2026-0238-app-owned-default-xiaoz.md)

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-31（ZP-2026-0238 内置身份保护与普通包导入）
> Verified: 2026-12-31
> Code-Anchor: src/state/pet-preferences-service-operations.ts#createPetPreferencesOperations
> Code-Anchor: src/suite/pet-suite-package-install-service.ts#createPackageInstallService
> Code-Anchor: src/suite/pet-suite-package-import.ts#stagePetSuitePackageBundle
> Code-Anchor: src/state/pet-preferences-package-io.ts#importPetSuitePackageBundleWithResult
> Code-Anchor: src/state/pet-preferences-suite-package.ts#validatePetSuiteImportTarget
> 更新触发：开放桌宠包格式、资产引用与回收、套组头像或外部创作工具读写边界变化；动作模板 package migration 与显式选择兼容边界变化

## 职责

`Pet Suite Package / Asset Store` 负责定义 `z-pet` 中**可分享桌宠套组包**与**本机素材存储**之间的长期架构。

它回答下面这些问题：

1. 为什么用户导入别人分享的桌宠套组不应要求改代码或重新构建应用
2. 套组包中应如何同时携带 suite metadata、套组图库空间与可恢复素材
3. 系统内置素材、用户上传素材、导入套组素材应如何通过统一引用被解析
4. 导入包应如何安全安装到本机应用数据目录
5. 导出包应如何避免携带本机私有路径、临时状态或敏感凭据

它不负责定义公开分享市场、云同步协议、具体 UI 布局、压缩库实现细节或 AI provider 私有通信协议。

## Product Source

产品层事实来源是 `docs/product/桌宠套组产品说明.md` 与 `docs/product/开放桌宠包格式.md`。

产品层已经明确：导出套组时用户预期拿到的是一份可以分享的完整桌宠；导入套组时，这份文件应直接变成自己的一只新桌宠，不需要手动补齐原作者本机才有的素材或设置。

产品层也明确：开放桌宠包格式的本体是 `manifest.json + assets/ + thumbnails/` 目录结构，而不是某个 App 内编辑器的私有项目文件，也不是只能由 `.zpet` 后缀承载的私有格式。用户、社区脚本、外部 Agent skill、Hatch 工具链和未来恢复的桌宠实验室都应通过同一套包格式生成可导入桌宠。

因此，从架构上看，**“把素材放进 `src/assets` 并改 TypeScript import”只能用于官方内置套组，不能作为用户导入/导出机制。** 同样，桌宠实验室也不应拥有另一套只在 Lab 内部可读写的项目格式；它未来恢复时应读写同一开放包目录结构，并按需要导出为 `.zip` 或 `.zpet`。

## 当前问题

当前仓库里已经出现两条不同性质的资源路径：

1. `src/asset-store/pet-bundled-assets.ts` 通过 Vite 静态 import 管理系统内置素材。
2. `src/state/pet-preferences.ts` 当前 `PetSuitePackage` 只导出 suite 字段，把 `appearanceSources` 作为字符串保存。

这对官方预置套组是可工作的：新增某个官方内置套组时，可以把图片放入 `src/assets/`，通过构建产物分发给所有用户。

但这条路径不满足用户自由分享：

- 用户导入别人分享的套组时不能修改 `src/assets` 或重新 build 应用。
- Vite 产物 URL 是构建结果，不应成为长期可分享事实。
- 只导出本机图库引用而不导出素材内容，会导致另一台设备无法恢复桌宠表现。
- 本机私有路径即使能在作者机器上解析，也不能进入 portable package。

## 核心概念

### Built-in Asset

`Built-in Asset` 表示随应用安装包一起分发的系统素材。

它可以通过代码注册、Vite 静态 import 或后续 manifest 生成机制进入应用 bundle。它适合承载官方默认桌宠、示例套组和系统素材包。

Built-in asset 的稳定事实不应是构建后的 URL，而应是系统素材 ID，例如：

```ts
{ type: "system", assetId: "default-pet/idle" }
```

### User Asset

`User Asset` 表示由用户上传、从本机图库导入或从别人分享的套组包安装到本机的数据文件。

它不属于应用 bundle，也不应写入 `src/assets`。它存放在用户 profile 的素材分区 `<profile>/data/assets`（ZP-2026-0181），由 `src-tauri/src/profile.rs` 解析，不属于 Tauri 的 application support；安装、更新或卸载应用不会改写它。

User asset 的稳定事实应是本机 asset store 中的逻辑 ID，而不是作者机器上的绝对路径。

### Suite Asset Reference

`Suite Asset Reference` 表示套组中记录“这个动作槽位实际使用哪个素材”的稳定引用。

长期上，它应区分素材来源：

```ts
type SuiteAssetRef =
  | { type: "system"; assetId: string }
  | { type: "user"; assetId: string };
```

运行时不直接消费 `SuiteAssetRef`。应用状态层或 asset resolver 应先把它解析成 runtime-facing image URL，再交给 `Pet Image Manager` 和 renderer。

### Suite Provenance

`PetSuite.provenance` 描述本机套组来源。应用内置小 Z 使用 `builtin`，用户新建或复制的套组使用 `user`，开放包导入的副本使用 `imported`。三者共用 `PetSuite` 和运行时投影。套组策略按保留 ID 判定所有权，拒绝从名称、包元数据或持久化的来源声明推断内置身份。[套组策略](../../../src/suite/pet-suite-policy.ts)

### System Registry

`createBuiltinPetSuite()` 使用随应用发布的动作、公开人格和系统素材声明构造 `default-suite`。偏好加载时重新生成该投影，应用更新后使用新版内容。导出时系统立绘保留稳定素材 ID，短片分页以 v4 资产随包携带。[应用内置默认桌宠边界](../state/builtin-default-pet.done.md) · [系统素材注册表](../../../src/asset-store/pet-asset-registry.ts)

### Installed Asset Store

`Installed Asset Store` 表示当前设备上的用户素材落盘区域。

它负责保存导入套组包中的素材、用户上传图片以及后续可复用的本机素材文件。它是本机状态的一部分，但其中**进入某个套组图库空间的资产内容**在导出该套组时应被重新打包进 portable package。这里既包括动作组当前实际使用的素材，也包括作者明确放入套组图库、供导入者继续替换和二创的候选素材。

### Suite Gallery Space

`Suite Gallery Space` 表示一只桌宠套组拥有的可分享图库空间。它的完整数据归属由 `docs/architecture/state/pet-suite-gallery-space.done.md` 定义。

`.zpet` 导出收集动作使用的用户立绘和当前套组图库的非系统素材。系统立绘保留稳定 system asset id。短片分页的归属由套组短片表与素材绑定决定，独立于图库成员关系。

### Portable Suite Package

`Portable Suite Package` 表示用户导出的开放套组包事实。

长期推荐它采用：

```text
<suite-name>.zpet
  manifest.json
  assets/
    idle.webp
    rest-phone.webp
    feedback-shy.webp
  thumbnails/
    preview.webp
```

这里的目录结构是格式事实；`.zip` 是标准 zip 分发形态，`.zpet` 是 Z-Pet branded zip extension。关键不是扩展名本身，而是固定入口 manifest、包内相对资源路径和可校验资产描述。主应用导出默认仍生成 `.zpet`，普通控制台导入入口只选择 `.zpet` / `.zip`；Agent、CLI 和底层安装服务仍可把目录作为 authoring / 交付载体送入同一套 package validation 和 install service。

### Open Package Authoring Shape

开放包格式允许创作者先以普通目录维护一只桌宠，再打包成 `.zip` 或 `.zpet`。这个 authoring source directory 不是 runtime 直接消费对象，而是 portable package 的可读写来源：

```text
my-pet/
  manifest.json
  assets/
    idle.webp
    rest-phone.webp
    feedback-happy.webp
  thumbnails/
    preview.webp
```

从架构上看，目录、zip archive、Hatch run folder、Agent skill 输出目录和未来桌宠实验室工程缓存都不应成为新的 suite schema。只有通过 manifest / bundle / archive / import 边界校验后的 package facts 才能进入 suite library。

这条规则带来几个约束：

- `manifest.json` 是开放包格式的入口，不是 preferences 大对象的未清洗 dump。
- `assets/` 中的图片只能通过包内相对路径被 manifest 引用，不能依赖作者本机绝对路径。
- 打包器、校验器、预览器和未来编辑器都应复用同一套 manifest 语义，而不是分别定义自己的槽位协议。
- 主应用可以支持“选择文件导入”和“选择目录导入”，但 directory、`.zip` 与 `.zpet` 都必须先进入同一套 package validation，再安装为本机 suite。
- Runtime、Pet Image Manager、Scheduler 和 Orchestrator 永远不直接读取 authoring directory 或 zip entries。

开放格式的目标是让外部工具可以生产包，而不是让外部工具绕过导入安装边界直接写 preferences、asset store 或 runtime state。

## 包格式边界

### Manifest

`suite.idleMotionStyle` 是 v3 和 v4 的可选展示字段。值 `vertical` 表示「上下呼吸」，字段缺失时使用「呼吸轻摆」。v3 导入会将未知值按缺失处理，v4 会拒绝这种改变清单语义的规范化。包内编码保持兼容：`sway` 始终省略字段，所以手选轻摆与从未选择在跨包往返后都按轻摆播放，不再区分。

作者工具的 `zpet-authoring-config` v1 在根级接受可选 `idleMotionStyle`。自 z-pet-tool 0.3.6 起缺省即为 `vertical` 并写入 `suite.idleMotionStyle`，图片键、显式动作组与 Hatch 共用同一缺省；显式 `sway` 在成品省略字段，其他值作为作者输入错误处理。手写清单时应主动写入 `"idleMotionStyle": "vertical"`。

`manifest.json` 应保存 portable suite 的可恢复事实，例如：

```json
{
  "format": "zpet",
  "version": 3,
  "metadata": {
    "id": "example-pet",
    "name": "Example Pet",
    "author": "Z-Pet",
    "version": "1.0.0",
    "description": ""
  },
  "suite": {
    "name": "Example Pet",
    "idleMotionStyle": "vertical",
    "schedulerConfig": {
      "freeActivityDelayMs": 20000,
      "freeActivityDelayJitterMs": 2000
    },
    "appearanceRefs": {
      "idle": { "type": "package", "assetId": "idle" }
    },
    "actionGroups": {
      "version": 2,
      "groups": [
        {
          "id": "rest-phone",
          "source": "imported",
          "lifecycle": { "state": "active" },
          "display": { "name": "玩手机", "description": "" },
          "behavior": {
            "stateGroupId": "free-activity",
            "trigger": { "triggerRef": "scheduler.free-activity" },
            "motion": { "selectedAppliedActionId": null },
            "duration": { "type": "fixed", "durationMs": 5000 },
            "returnTarget": { "type": "idle" }
          },
          "visual": {
            "slotRef": "free-activity",
            "materialPool": {
              "materials": [
                {
                  "id": "mat-rest-phone",
                  "assetRef": { "type": "package", "assetId": "rest-phone" },
                  "enabled": true
                }
              ]
            }
          }
        }
      ]
    },
    "actionRoutes": {
      "version": 1,
      "routes": [
        {
          "id": "route:scheduler.free-activity",
          "trigger": { "token": "scheduler.free-activity" },
          "selection": {
            "type": "pool",
            "actionGroupIds": ["rest-phone"],
            "policy": "shuffle-bag",
            "avoidImmediateRepeat": true
          },
          "completion": { "type": "return", "target": "idle" }
        }
      ]
    },
    "galleryItems": [
      {
        "id": "gallery-idle",
        "name": "Idle",
        "originalImageName": "idle.webp",
        "userImageName": "idle.webp",
        "assetRef": { "type": "package", "assetId": "idle" }
      },
      {
        "id": "gallery-alt-smile",
        "name": "Alt Smile",
        "originalImageName": "alt-smile.webp",
        "userImageName": "alt-smile.webp",
        "assetRef": { "type": "package", "assetId": "alt-smile" }
      },
      {
        "id": "gallery-system-default",
        "name": "System Default",
        "originalImageName": "default-pet-idle.webp",
        "userImageName": "default-pet-idle.webp",
        "assetRef": { "type": "system", "assetId": "default-pet/idle" }
      }
    ],
    "aiPersona": {
      "name": "Example Pet"
    }
  },
  "assets": {
    "idle": {
      "path": "assets/idle.webp",
      "mime": "image/webp",
      "size": 123456
    },
    "rest-phone": {
      "path": "assets/rest-phone.webp",
      "mime": "image/webp",
      "size": 123456
    },
    "alt-smile": {
      "path": "assets/alt-smile.webp",
      "mime": "image/webp",
      "size": 123456
    }
  }
}
```

当前新导出的 portable suite 应优先写入 `schedulerConfig` 与 action group 上的 `durationMs`，不再把 suite-level `restConfig` 当作新 schema 的主入口。`free-activity` 是唯一自由活动 visual slot；`rest-phone` 等名称仅是稳定 opaque action-group / asset ID。一次性离线升级可读取旧包或旧偏好中的 `restConfig`；已转换的 v3 包仍可保留该配置供当前投影读取。普通 importer 只接受当前包契约，不在导入时转换旧包：

- `schedulerConfig` 缺失时，可从旧 `restConfig.idleRestDelayMs` / `idleRestDelayJitterMs` 推导 free activity delay；
- 旧包缺少显式 action group duration 时，`restConfig.restDurationMs` 可作为 legacy `rest-*` action-group ID 的 duration fallback；
- 新保存 / 新导出不应依赖 suite-level `restConfig.restDurationMs` 表达动作组时长。

两种 manifest 还支持以下配置。

- `metadata`：包级公开展示信息，包括 id、name、author、version 和 description；`metadata.id` 不参与本机 namespace、覆盖或去重。
- `actionGroups`：`version: 2` canonical action groups，可携带素材池、`durationMs`、`selectedAppliedActionId` 和 package asset refs
- `actionTemplates` 与 `actionTemplatePlaybackVersion: 2`：携带套组自有模板及显式播放语义。新导出始终保留版本标记；缺失标记的旧包在导入时迁移旧摸头循环，历史 `peek-out` / 默认选择转为 `happy-sway`，其他仍可解析的 once 模板在该摸头动作组中生成独立 loop 副本。已退役的 `double-take` / `notice-pop` 保留为不可用显式引用，不转为 `notice-loop` 或 `expression-pop`，不生成专用副本；动作组、素材、触发、停留和回落配置仍保留，用户可在导入后重选有效模板。版本 2 的选择直接遵循模板定义，不再次迁移；未知版本拒绝导入。
- `actionRoutes`：`version: 1` canonical trigger、pool 和 completion routes
- `galleryItems`
- `aiPersona`
- `appearanceRefs`、action group `assetRef` 和 gallery item `assetRef` 中的 `{ type: "package", assetId }`

纯图套组使用 manifest v3，带短片的套组使用 v4。两版都从本机 `actionGroupsV2` 和 `actionRoutes` 派生公开 `actionGroups`（`version: 2`）与 `actionRoutes`（`version: 1`）。v4 另外输出 `suite.clips` 和候选素材 `clipRef`，v3 拒绝这些字段。片段仍有绑定时，即使绑定全部停用，也按 v4 原样导出。解除最后一份绑定后，短片表移除相应声明，底层资产的生命周期由引用计数决定。字段、预算和校验规则见 [v4 短片协议](./pet-clip-package.done.md)。旧 v1/v2 包通过独立转换入口迁移后再安装。

Manifest 中禁止出现：

- 作者本机绝对路径
- `file://` 私有路径
- 运行时临时 blob URL
- Vite 构建 hash URL 作为可分享事实
- API key、token、账号凭据或本机私密上下文

### Package Asset

包内 `assets/` 应包含恢复当前套组图库空间所需的非系统素材。

导出打包当前套组图库中的 user/imported 立绘。旧数据兼容窗口内可以补充打包当前套组实际引用但缺少图库条目的 user asset，同时保留 migration diagnostic。经过 canonical sanitize / bootstrap convergence 的新数据必须在导出前已具备 membership。系统内置立绘可以通过稳定 system asset id 引用恢复。

v4 的 `suite.clips[*].pages` 专用顶层 `assets` 键具有 `clip-page` 资产用途。每个分页只能属于一个片段，不能兼作代表图、封面、图库、头像或裁切源。安装后分页仍存放在受管资产区，由 `PetSuite.clips` 持有本机引用。资产目录将 `clip-page` 排除出图库归属收敛和头像候选。复制独立的套组声明与绑定时可共享同一份底层分页文件。缓存轮廓由接收端从透明成品生成，按内容摘要缓存，可随时重建。

### Versioning

`format` 和 `version` 必须是导入校验入口。

旧 v1/v2 提示适用的离线转换路径，高于 v4 的版本提示升级应用。两种拒绝都在套组安装前发生。manifest 主版本独立于作品 `metadata.version`、动作组与路由版本、安装任务协议和备份外层版本。

## 本机 Asset Store

### 安装位置

导入套组包时，资源安装到用户 profile 的素材分区，而不是项目源码目录，也不进入应用的 application support。

落点由 profile resolver（`src-tauri/src/profile.rs`）决定，各平台一致：

- 日常 profile：`~/.zpet/data/assets`
- 隔离 profile（非默认 identifier 或显式 `ZPET_PROFILE_HOME`）：`<profile home>/data/assets`

原生文件命令只在这一个托管根目录内读写，并拒绝路径逃逸与 symlink。前端需要展示本机文件时，由 resolver 把安装后的路径转换为 webview 可加载 URL（Tauri asset protocol / `convertFileSrc()`），而不是把绝对路径写进 suite；asset protocol 只放行这一棵子树和聊天附件目录。

目录形态（`installed-assets.json` 是带 revision CAS 的索引，`.staging/` 是暂存区）：

```text
<profile home>/data/assets/
  installed-assets.json
  imported/
    <source>/<content-id>.webp
  uploads/
    <asset-id>.webp
  .staging/
    <staging-id>/
```

### 在线安装边界

在线安装（控制台、内置 AI/Hatch、外部客户端）不再由各窗口各自 commit，而是走同一 app-owned 安装 job：

- job 根为 `AppLocalData/install-jobs/`：`jobs/<operationId>.json`（身份、状态、结果）、`payloads/<operationId>/`（不可变快照）、`evidence/<operationId>.json`（已提交证据）、`drop/<operationId>/`（外部投递区）、`instance.json`（实例描述）与 `executor.json`（执行器代次）。
- 只有 `main` WebView 注册执行器并 claim job；控制台与聊天只提交和投影状态。外部客户端只能写 `drop/<operationId>/`（先写 payload，最后写 `request.json` ready marker 并唤醒实例），不能写 job、canonical、asset index 或成功回执。
- 提交约束为 `operationId → payloadSha256 + contentPolicyVersion + plannedSuiteId + packageInstanceId`；同 ID 不同输入返回身份冲突，重试不产生副本，新 operation 才允许复制同一包。
- 每个 operation 独占 `packageInstanceId`，资产仍落在 `user:imported/<package-instance-id>/…`；commit 前失败只回收本 operation 未被引用的资产，commit 后只补写回执。
- 提交证据 `install-jobs/evidence/<operationId>.json` 记录 operationId、实际 suiteId 与 committed revision，使 256 条滚动 mutation 回执淘汰后仍能对账“已提交但 job/回执未更新”。
- 保留身份检查覆盖提交方、原生队列和主窗口执行器。安装、升级或恢复若指定 `default-suite`，返回 `suite-protected`。宿主在快照复制和 job 持久化前拒绝请求，执行器在读取包、写 journal 和安装素材前复查已入队的目标。[安装服务](../../../src/suite/pet-suite-package-install-service.ts) · [宿主队列](../../../src-tauri/src/commands/install_jobs.rs)

### 官方桌宠目录与按需安装

[原生命令](../../../src-tauri/src/commands/pet_hub.rs)仅向 `pet-console` 开放 `pet_hub_catalog`、`pet_hub_preview`、`pet_hub_install`。控制台只传页码、作品与发行 ID、预览位置或操作 ID。宿主从固定官网读取公开目录，每页 100 条，最多 10 页，预览仅返回受限静态 WebP。仅发行资源允许一次 HTTPS 跳转到指定对象存储桶。迁移分发域名或存储桶时需同步审阅跳转约束。

下载时宿主重新确认作品与发行均已发布，校验格式版本和大小上限。控制台和宿主均接受目录声明的 manifest v3、v4。临时文件在提交后清理。[安装队列](../../../src-tauri/src/commands/install_jobs.rs)核对实际字节数和 SHA-256，再交给主窗口沿用包解析与入库流程。此后通过该队列导入的 `.zpet` / `.zip` 在本机套组保留 `importedPackageSha256`，随整包替换与恢复更新。导出、复制和包内自报字段均不能传递此身份。[发现页](../../../src/console/pet-discovery.ts)用官网已发布版本摘要匹配本机副本，不根据名称选择升级对象。

「下载并换上」的切换意图仅在发起控制台保留，以操作 ID 关联终态。安装服务仍只入库。[偏好操作](../../../src/state/pet-preferences-service-operations.ts)在换宠时检查原活动套组，调用既有 `assistant_begin_suite_handoff` 的 `onlyIfIdle` 分支。在套组锁下确认无交接和活动请求才阻止新任务，跳过中断流程，提交时再次检查当前选择，完成后释放。

### 外部套组管理队列

外部套组查询与管理写入使用 `AppLocalData/management/inbox/<requestId>/request.json`。宿主监听 inbox 及子目录，发现 ready marker 或带 marker 的请求目录到达后向 `main` 发送 `management-pending`。主窗口订阅后立即扫描，并每 20 秒补扫一次，覆盖启动期间到达、监听失败和漏通知。执行器先处理已受理的待领请求，再立即扫描 inbox，以便启动恢复占满队列时也能处理新投递。受理沿用实例、运行代次与请求身份校验，队列为空时省去认领。执行期间的通知合并为一轮后续扫描，查询返回 `responses`，写操作结果记在 `receipts`。重启复位已受理的请求，对未受理的旧代次投递返回 `stale-generation`。[宿主](../../../src-tauri/src/commands/pet_management.rs) · [执行器](../../../src/pet-app/management-executor.ts)

### 显式包替换与恢复（ZP-2026-0173）

普通 `suite-import` 仍只追加新 suite。升级和恢复使用独立 `suite-package-upgrade` / `suite-package-restore` mutation，目标绑定明确 suite ID 与读取时 revision；升级 job 另绑定 payload SHA-256。包导入器只有在显式传入 replacement target 时才重用现有 suite ID，不按公开 metadata 推断目标。

应用内置小 Z 没有上一版本恢复槽。Agent 在校验工具参数时拒绝升级、恢复内置身份，CLI 在投递前拒绝对保留身份的写请求。管理通道仍支持选择内置小 Z，删除预览会列出 `suite-protected`，实际删除或恢复会在交接和偏好提交前失败。[Agent 包工具](../../../src-tauri/src/commands/assistant/app_tools/package_contract.rs) · [套组管理](../../../src/state/pet-suite-management.ts) · [管理 CLI](../../../ops/pet-control.mjs)

每个用户套组的 preferences 本机字段 `suiteRecoverySlots[suiteId]` 最多存一份 `PetSuite` 快照和时间戳，独立于 `.zpet` 的 `PetPortableSuite`。快照和当前套组中的立绘与短片分页引用一同交给 `collectAppDataAssetReferenceCounts`。升级交换提交前旧资源受当前引用保护。提交确认后，GC 只回收当前套组、恢复槽和其他套组均未引用的文件。`suiteRecoveryCorruptSuiteIds` 记录无法结构化读取的槽位，恢复拒绝并保留当前套组。

升级与恢复复用 `install-jobs` 持久队列、单一 main executor、preferences CAS 和 `state/imports/` journal。升级先验证不可变 payload 并写本 operation 拥有的新资源，再单次 CAS 替换 suite 与旋转槽位。恢复不接受包 payload，按 suite ID 和 expected revision 单次 CAS 交换 current 与 slot。只有 commit 确认后才完成 job 并做资产 GC；提交结果未知时依赖 canonical commit evidence / journal 对账，不提前清理。

### Asset ID

导入后的 user asset 应生成本机稳定 ID，例如：

```text
user:imported/<package-instance-id>/idle
user:upload/<asset-id>
```

这个 ID 可以进入本机 suite library。导出时再根据 ID 找回真实文件内容并写入 portable package。

### 解析链路

长期解析链路应是：

```text
PetVisualSlot
  -> SuiteAssetRef
  -> AssetRegistry lookup
  -> Installed/Built-in AssetEntry
  -> runtime-facing src / hitTestSrc
  -> Pet Image Manager snapshot
```

`Pet Image Manager` 仍然只负责 `slot -> asset -> snapshot` 的图片解析，不负责读取 zip、安装文件、决定导入策略或理解 suite package。

## 导出流程

导出当前套组时，应从 active suite fact 生成 portable package。

流程应为：

1. 读取当前 active suite。
2. 收集 active suite gallery space 中的 asset refs。
3. 对历史数据兼容路径，补充收集 suite 中实际使用但尚未进入 gallery membership 的 user asset refs；新写入路径由 suite catalog normalizer 先补齐 membership。
4. 对系统立绘写入稳定 system asset id。
5. 对 user/imported 立绘从 installed asset store 读取文件，复制进 package `assets/`，并在 manifest 中写入相对路径、mime 和 size。
6. 按短片声明收集分页字节，包括系统分页，分别写入 `assets/` 并重写页引用。无短片时输出 v3，有短片时输出 v4。
7. 排除本机短片开关、播放状态、轮廓缓存及其他 local app state、控制台草稿、凭据和本机私有路径。
8. 生成 `.zpet` 文件。

导出包不应包含用户本机全局图库中未加入当前 suite gallery space 的临时资源。图库本身不是 package owner；suite gallery space 才是“哪些候选素材属于这只桌宠”的事实来源。

导出按持久化成员关系收集素材，不做跨套组过滤：同一 `user` asset 可以同时属于多个套组（复制 / 导入后的合法候选），每个套组导出自己 gallery space 内的成员。跨套组泄漏的残留属于持久化数据问题，必须用 `src/state/pet-suite-gallery-contamination-repair.ts` 的显式证据修复，不能靠导出时按 assetId 过滤掩盖；否则真实归属套组激活时同一资产会被误删。

`src/state/pet-preferences-package-io.ts` 从 preferences snapshot 选择 active suite 或指定套组并取得其 portable DTO。随后 `src/suite/pet-suite-package-export.ts#exportPetSuitePackageArchive` 为 appearance refs、action group refs 和 suite gallery items 中的 user/imported assets 建立 package asset id，通过同一个映射去重。system asset ref 保留稳定 ID。

`.zpet` authoring 入口 `ops/build-lore-zpet.mjs` 通过 `ops/load-suite-package-factory.mjs` 消费 `src/suite/pet-suite-package-factory.ts` 的 canonical system suite projection。它不再拥有独立的 action-group、trigger token 或 route 默认表；构建产物的 group id、route id、pool 选择和 V2 `triggerRef` 均来自同一套运行时模板事实。`src/suite/pet-asset-identity.ts` 规定素材身份优先级为 canonical `SuiteAssetRef` 解析结果、owner raw source、最后才是 resolved cache；raw source 与 cache 是运行时投影，不进入 portable manifest。

导入时 `PetSuite.packageMetadata` 保留公开包级 id、name、author、version、description，重新导出使用这份 suite-owned metadata。本机 suite id 与 import instance id 独立生成。两版 portable manifest 中的 display、material id、enabled、label、weight、tags、cover、route graph 及 v4 短片绑定随包往返，并按载体重写素材引用。导出仅从 canonical refs 找回素材字节。`appearanceSources`、`imageSrc` 和 `resolvedMaterialSources` 属于本机投影。

Hatch `interactionProfile` 是受 `contracts/hatch-interaction-profile.v2.json` 约束的 provenance 摘要。manifest 校验使用同一 contract 的 route、free-activity action-group ID 与 forbidden-state vocabulary；未知 token、冲突或未知字段会产生 `invalid-interaction-profile` 诊断并拒绝包，不能静默降级为可信安装摘要。

桌面端图库上传会先把图片安装到 app data asset store，再把稳定 user asset 引用追加到上传开始时的目标套组。浏览器上传与历史 PNG/WebP Data URL 图库条目会在导出时嵌入包内；无法恢复的图片必须使导出明确失败，不能静默省略图库条目。

当前 package archive / bundle 层允许携带可选 `thumbnails/preview.webp`。该 preview 是用户或 Agent 审阅包内容的辅助 payload，不属于 manifest `assets`，不参与 suite gallery space 恢复，也不会在导入时安装为 user asset。

## 导入流程

导入 portable package 时，应创建本地新套组。

推荐流程为：

1. 检查指定的安装或替换目标，再将包解压到临时 staging 目录。
2. 校验 manifest schema、format、version。
3. 校验每个资源路径必须是包内相对路径，禁止 `../`、绝对路径、空字节、超长路径和 symlink/hardlink。
4. 校验文件数量、总大小、单文件大小、mime 类型、扩展名、实际文件头、图片尺寸、package ref 和 system ref。v4 还需在写文件前完成分页测量、解码及像素校验。
5. 将资源安装到 app data asset store。
6. 为安装后的 package asset 生成新的本机 user asset id。
7. 普通安装使用这次导入独有的本地 suite id，在线 job 使用受理时已固定的 ID。
8. 恢复 suite gallery membership，并把立绘和短片分页的包内引用重写成本机 user asset refs。
9. 把 suite 追加到 suite library，但不改变当前 active suite，除非后续产品明确要求导入后自动切换。
10. 清理 staging 目录。

任一步失败都应回滚，不应留下半安装资源或半创建 suite。

归档与 bundle 入口先调用 `validatePetSuiteImportTarget`，拒绝保留身份、重复占用的安装 ID、缺失的替换目标及两种 ID 不一致的请求。随后 `src/suite/pet-suite-package-import.ts` 校验包，将 package asset 安装为本机 `user:imported/<package-instance-id>/<asset-id>`，并重写外观、动作、图库与分页引用。短片分页跳过单张立绘几何预计算。导入适配层组装本机套组，在生成可选头像和恢复图库成员后返回待提交的 preferences snapshot。每次普通导入均保留包名，同名套组按本地 ID 区分。

线上安装完成 staging 后，main 执行器以 job 已绑定的套组 ID 向最新 preferences 提交候选套组。普通安装按 operation ID 对账，保留期间保存的设置、套组和当前 active suite。显式替换和恢复还校验目标 revision。

外部管理 CLI 的 `suites list/show` 以 `currentVersion` 返回当前套组的包版本，以 `recoveryVersion` 返回恢复槽里的上一版本。`appearanceSlotCount` 和兼容字段 `assetCount` 统计有图片的外观槽位。安装与升级回执的 `assetCount` 统计包内资产，例如头像和仅由动作组引用的图片也计入。

### 免 UI 离线导入（ops 工具，ZP-2026-0148）

`ops/import-zpet.mjs`（`npm run ops:import-zpet`）把同一套导入与提交语义搬到 Node，用于对**已停止实例**做离线安装：套组恢复、跨机搬运、给隔离 dev 实例或 E2E 准备数据。它不是产品通道；控制台只提供「导入桌宠包」，应用内助理 inbox 仍可接收 Agent / CLI 交付的包。

- 行为边界：只接受停止的实例（检测到 z-pet 进程即拒绝，`--force` 才越过）；默认 dry-run，`--apply` 才写；写入前把 `state/` 与 `pet-images/installed-assets.json` 备份到 `local/backups/<日期>-<slug>/` 并写 SHA256SUMS；不切换 active suite，不碰 `ai-settings.json`、凭据与聊天数据。
- 离线导入复用 `src/state/pet-preferences-package-io.ts` 接入同一套 archive、bundle 校验和 asset ref 重写。套组提交依次经过 `createPetPreferencesSaveCandidate`、`sanitizePetPreferences`、`createStoredPetPreferencesValue` 和 `PreferencesRepositoryEngine.commit`（kind `suite-import`）。
- 资产落盘走 `ops/zpet-fs-asset-store-driver.mjs`，逐条对齐 Rust 侧 `src-tauri/src/commands/app_data_assets.rs` 的边界：索引 revision CAS（写方自增）、原子写、私有目录、路径与 mime 校验、符号链接拒绝。
- 幂等：package instance id 由包内容 sha256 派生（`zpet-<sha256 前 16>`），同包重跑复用同一批 `user:imported/<instance-id>/<asset-id>` 资产身份（替换而非追加）；`operationId` 同样由内容派生，命中回执即报 `already-imported` 并跳过写入，需要重复导入时用 `--operation-id` 显式指定。
- 离线失败处理由工具回滚本次新装资产与索引条目，并保留此前提交已引用的资产身份。线上安装使用上述 journal 与提交回执对账。
- 内容风险闸：默认拒绝含 `do-not-import` 的路径，避免把格式合法但内容已回退的归档包（见 ZP-2026-0138 / ZP-2026-0141）重新导入；越过得用 `--allow-archived-content`。
- Node 通过注入的 WebP 解码器执行同一 v4 像素校验。单张立绘的 `transparentBounds` 由运行期几何提供者在需要时补齐。

### 外部工具的 canonical 判定（ZP-2026-0152）

自由活动旧槽位的一次性升级由 `ops/convert-legacy-zpet.mjs`（旧包）和 `ops/upgrade-installed-free-activity.mjs`（显式套组范围的安装态候选）承接。包转换先验证 canonical 再落输出；安装态转换使用当前 validator 检查内容不被删除，但不以 sanitizer 重建用户数据。两者共用 `ops/free-activity-upgrade-core.mjs` 的冻结旧默认动效事实，在旧槽位丢失前显式解析。普通 importer / runtime 不读取这个离线模块。安装态工具只生成隔离候选，不替代 repository CAS 提交、备份或维护者确认；版本、备份、读回和恢复边界见[操作说明](../../ops/free-activity-upgrade.md)。

外部构包器（Python 工具链、CI、应用分发的作者组件）使用 Node 校验适配作为包合法性门禁。开发入口 `ops/zpet-canonical-validate.mjs` 与 `npm run build:authoring` 产出的 `dist-authoring/zpet-canonical-validate.mjs` 复用应用的 `parsePetSuitePackageArchive`、`createPetSuitePackageBundleFromEntries` 和 v4 分页像素检查。Node 使用 Photon 解码，随包构建内联其 WebAssembly。结构化结果遵循 [canonical 校验契约](../../../contracts/zpet-canonical-validation.v1.json)。`ok` 是合法性判定，`issue` 提供可定位的清单或短片像素错误。校验器只读目录或归档。Python `zpet assemble` 在校验通过后交付成品，失败保留结构化报告。

## Suite Provenance 与 Capability Policy

内置小 Z 可以选择和只读导出。编辑、重命名、删除、复制、包升级和上一版本恢复只面向用户套组。应用更新后，用户套组仍使用各自的配置与本机素材，系统素材引用由当前注册表解析。[应用内置默认桌宠边界](../state/builtin-default-pet.done.md)

开放包只传递可分享的内容，导出省略 `suite.id` 和 `suite.provenance`。v3 与 v4 读取时忽略包内自报的 `suite.provenance`，包括旧版小 Z 包的模板来源。v4 对其他字段继续执行无损校验。导入适配层使用独立的本机身份，强制将结果标记为 `imported`。官方小 Z 包、同名包、重复导入和备份中的用户包共用此规则。[包导入适配](../../../src/state/pet-preferences-suite-package.ts) · [可移植字段](../../../src/suite/pet-suite-portable.ts) · [v4 清单校验](../../../src/suite/pet-suite-clip-manifest.ts)

## 与 Gallery 的边界

Gallery 负责素材浏览、命名、预览和选择。它可以展示：

- built-in system assets
- user uploaded assets
- imported package assets

但 Gallery 不拥有 suite package 格式，也不决定导入导出策略。

当用户在动作编辑中为动作组选择图库素材时，动作编辑应把选择结果写成当前 active suite 的 `SuiteAssetRef`。Gallery 可以维护用户可见名称和浏览排序，但 suite gallery membership 应属于当前 active suite。套组导出关心的是当前 suite gallery space，而不只是当前 suite 实际使用到哪些 asset refs。

导入包内立绘获得新的本机 ID，合格图片默认加入新套组的 gallery space。短片分页由绑定持有，只用于渲染与重建点击轮廓。

[导入](../../../src/suite/pet-suite-package-import.ts)在补齐图库后按本机套组规划 v4 重导。原内容超出清单或资产预算会回滚本批写入。仅自动生成的头像导致超限时，跳过该头像并保留原包内容。备份恢复沿用备份里保存的头像状态。[导出](../../../src/suite/pet-suite-package-export.ts)保留作者的图库 ID，本机安装时生成的图库键重新映射为包内唯一 ID，避免泄漏本机安装标识。

## 与 Preferences / App State 的边界

`src/state/` 负责 preferences 和 suite library 的持久化编解码、迁移与版本提交，经 `pet-preferences-package-io.ts` 消费 `src/suite/` 的包服务。包服务通过注入的回调取得已解析的本地套组，线上执行器再通过注入的提交与 journal 接口落库。preferences schema 保存套组及其资源引用，并排除以下内容。

- 大体积图片内容
- 作者本机绝对路径
- 运行时临时 URL
- 导入过程 staging 状态
- 敏感凭据

图片文件内容应进入 app data asset store。preferences 只保存可恢复的逻辑引用、suite gallery membership 和 suite metadata。

## 与 Runtime 的边界

Runtime 不读取 package，不理解 asset store，也不消费 suite 原始结构。

当 active suite 改变时，应用状态层解析 `SuiteAssetRef`，向 Runtime、Orchestrator、Scheduler 和 Image Manager 投影 `PetAppearanceConfig`、动作组设置和节奏配置。短片使用当前套组的分页引用快照及受限读取器，播放边界见 [桌宠运行时](../runtime/pet-runtime.done.md)。

这保持 `docs/architecture/runtime/pet-runtime.done.md` 与 `docs/architecture/assets/pet-image-manager-design.done.md` 的既有边界：运行时只执行当前行为和视觉语义，图片管理器只解析已经整理好的素材配置。

[冷启动索引](../../../src/bootstrap/default-pet-context.ts)按当前套组的外观、动作素材、头像与短片表选取资产。分页独立于代表图，停用的短片仍要能在重启后试演、启用和导出。解除绑定后，当前套组和恢复槽都没有引用的页才可回收。升级和恢复触发清理，普通编辑不承诺即时删除磁盘文件。

## 安全约束

导入 portable package 必须满足：

- 不信任 zip 条目路径。
- 不允许路径逃逸、绝对路径、隐藏设备路径或控制字符。
- 不允许 symlink/hardlink。
- 限制包总大小、文件数量、单文件大小和图片尺寸。
- 只允许受支持图片类型。当前 portable package 导入白名单仅包含 `png` 与 `webp`。
- 不支持 `svg`、`jpeg`、`gif`、`avif` 或其他图片格式进入 portable package。当前桌宠素材强依赖 AI 生成图片、透明通道和静态可控表现，优先收窄格式以降低安全校验、透明通道一致性和运行时表现复杂度。
- 对 `png` / `webp` 必须同时校验 manifest mime、文件扩展名、实际文件头、文件大小和图片尺寸。
- v4 分页的容器、尺寸、资源角色、引用与解码预算先于像素解码校验。随后检查逐帧 alpha 和末页透明填充，并从成品生成点击轮廓。
- manifest schema 校验必须先于安装。
- package refs 必须能在 manifest `assets` 中找到；system refs 必须能在内置 asset registry 中找到；portable manifest 不接受 user refs。
- 安装应先进入 staging，再原子移动。
- 导入失败不得改变 active suite 或覆盖已有 suite。

导出 portable package 必须满足：

- 不导出 API key、access token、refresh token、账号凭据。
- 不导出本机窗口位置、控制台布局、临时表单草稿。
- 不导出本机私有路径。
- 不导出未加入当前 suite gallery space、也未被当前 suite 实际引用的本机临时资源。

## 当前代码位置

当前已经存在的相关代码：

- `src/suite/pet-suite-model.ts` 定义 `SuiteAssetRef`、`PetSuite` 和 `PetGalleryItem`。`src/suite/pet-suite-package-dto.ts` 定义 `PetSuitePackage` 和 `PetPortableSuite`。`src/state/pet-preferences-types.ts` 定义 `PetSuiteLibrary`，并为 suite types 提供旧入口兼容。
- `src/asset-store/pet-asset-registry.ts`：当前最小 `AssetRegistry` / resolver 位置，负责把 `default-pet/<slot>` 这类 system asset id 解析成 bundled runtime URL；也支持通过调用方传入的 installed user asset registry 解析 `user:*` 逻辑 ID。真实 user asset registry 由 app data asset store 读取 index 后投影产生。
- `src/asset-store/pet-installed-asset-store.ts`：installed user asset index 的最小纯数据边界，负责整理本机 user asset 条目、校验 user asset id / mime / size / image size，并投影出 resolver 可消费的 installed user asset registry；文件落盘、Tauri 文件 URL 转换和引用清理由 app data asset store 与 Tauri driver 承接。
- `src/suite/pet-suite-package-manifest.ts`：portable suite package manifest 的最小纯数据边界，负责创建、解析、序列化和清洗 open package manifest，校验 package asset refs / assets / suite metadata / suite gallery membership，并把可分享套组包与本机 installed asset registry 的边界固定下来。
- `src/suite/pet-suite-package-bundle.ts`：portable suite package bundle 的纯 TypeScript 校验层，负责在 zip、Tauri filesystem 或 UI 介入前，把已清洗的 manifest 与内存中的 package asset payload 对齐，校验 package refs、metadata 与 payload 一致性，并可保留可选 package preview payload，返回确定性的 bundle 结果或 `null`；它不读取文件、不计算 hash、不安装素材，也不触碰 suite library 状态。
- `src/suite/pet-suite-package-archive.ts`：portable `.zpet` archive 的纯 TypeScript zip reader / writer，负责把 `PetSuitePackageBundle` 序列化为包含 `manifest.json`、`assets/*` 与可选 `thumbnails/preview.webp` 的 archive bytes，并从 archive bytes 读回 manifest、asset payload 与 preview payload 后复用 manifest / bundle 层校验；它不负责文件选择、Tauri 文件系统、导入 staging、hash 计算或安装到 app data asset store。
- `src/suite/pet-suite-package-import.ts` 提供 archive / bundle staging，校验包、安装资源、重写引用并生成可选头像。资产安装失败或调用方拒绝候选套组时，staging 回滚本次安装的资源。
- `src/state/pet-preferences-package-io.ts` 提供基于 preferences snapshot 的导入导出入口。普通导入追加套组，传入显式 `replaceSuiteId` 时替换对应套组。待提交快照保留当前激活套组。
- `src/suite/pet-suite-package-export.ts` 从已选择套组的 appearance refs、动作组 refs 与 suite gallery space 收集 user/imported asset refs，通过 export driver 读取 installed asset bytes，整理 size / mime，生成 manifest assets 与 package asset payload，并复用 archive writer 输出 `.zpet` bytes。
- `src/asset-store/pet-app-data-asset-store.ts`：app data asset store 的文件层编排边界，负责通过注入的 app data driver 读取 / 清洗 installed asset index。每次安装使用独立 UUID 文件名，把相对路径保存在 version-1 index 的可选 `installedPath`；旧条目继续由 asset id / mime 推导原路径，无需迁移目录。安装前校验 PNG / WebP 文件头与图片尺寸，并写入 `imageSize`；支持 staging 的 driver 先写 staging 再 commit，随后用已读 `revision` CAS 更新 index。CAS 失败时按文件路径复查最新 index，只清理本次未被提交的文件；成功替换后尽力清理旧版本。删除先 CAS 移除条目，再删除捕获的文件版本，失败恢复保留最新同身份条目，避免覆盖另一窗口重装结果。Tauri index 写回使用 8 MiB 上限、单调 `revision` CAS、同目录临时文件同步后原子替换；symlink、坏 JSON 和未知 schema 拒绝写回。该模块同时提供按 `PetSuiteLibrary` 统计 user asset 引用、按 asset id 删除文件与 index 记录、以及清理未被 suite appearance / gallery membership / 旧 src 字段引用的孤儿 asset 的 GC 入口。`refreshInstalledAssetRegistry()` 把磁盘 index 中窗口内存 registry 快照缺失的资产就地合并进运行时 registry；preferences 读取路径在每次 load / revision reload 时同样执行，覆盖其他窗口。
- `src/asset-store/pet-tauri-app-data-asset-store.ts` 与 `src-tauri/src/commands/app_data_assets.rs`：当前 Tauri app data driver 与 Rust command 边界，负责把 asset store 相对路径写入 `<profile>/data/assets/`，返回绝对文件路径，并通过 Tauri v2 `assetProtocol` / `convertFileSrc()` 生成 webview 可加载 URL；Tauri 文件层支持 `pet-images/.staging/<staging-id>/...` 临时写入、同根 `rename` commit、staging 清理，并继续拒绝路径逃逸与 symlink。index、image 与 staging 的访问统一检查整个托管根目录，根目录本身为 symlink 时拒绝读 / 写 / 删除；Unix 首次 image 安装或 staging 创建即以 0700 创建根目录，临时原子写入的 image / index 文件为 0600。asset protocol 的静态 scope 为空：壳层启动时只按当前 profile 的解析结果登记 `data/assets/` 与 `data/conversations/attachments/` 两棵子树（`register_user_data_asset_scope`），不允许聊天数据库、设置、凭据或整个数据目录，隔离 profile 也无法经 `asset://` 触达日常 profile。
- `src/state/pet-preferences-service.ts`：当前 suite CRUD、active suite 切换与局部更新入口。
- `src/asset-store/pet-bundled-assets.ts`：系统内置素材来源，当前通过 Vite 静态 import 管理。
- [前端文件写入参数](../../../src/shell/tauri-command-policy.ts)与[宿主读取](../../../src-tauri/src/commands/binary_write.rs)使用二进制请求体。素材直写、暂存写入和导出整包这三个命令把路径及可选暂存 ID 放入 UTF-8 JSON 的 Base64 请求头。Tauri 回退消息通道时可接收有上限的顶层字节数组。窗口身份、原生对话框选中的导出路径、素材根目录、暂存 ID 和实际字节长度仍由相应宿主命令校验。请求头只传数据，不授予访问权。
- `src/asset-store/pet-clip-assets.ts` 与 `src/asset-store/pet-bundled-clip-pages.ts`：短片分页解析、短片命中轮廓缓存和系统分页来源。
- `src/asset-store/pet-appearance.ts`：`PetAssetEntry`、slot binding 与 resolved asset 基础类型；`src/pet-appearance.ts` 仅保留旧路径兼容 re-export。
- `src/asset-store/pet-image-manager.ts`：运行时图片解析边界。
- `src/console/app.ts`：控制台中的套组面板、图库、动作编辑素材选择入口。
- `src/gallery/pet-gallery-preview-app.ts`：图库详情和命名写回。
- 历史路径 `src/gallery/pet-gallery-import.ts` 与 `src-tauri/src/commands/gallery_import.rs`：临时本机图库 reimport 通道（硬编码单机目录），已于 ZP-2026-0111 退役删除；本机素材安装一律走 portable suite package 的「导入桌宠包」正式通道，目录载体只保留给 Agent / CLI 和底层交付。

当前仍需关注的长期代码边界包括：

- `.zpet` import 流水线中的 package 级 staging 事务：当前是每个 asset install 各自 staging + commit，并在导入失败时删除本次已 commit 的 imported asset；长期可进一步升级为整包资源先全部写入同一个 staging 事务，再批量 commit。
- 头像独立资产已经纳入 suite package：`PetSuite.avatar` 的成品与 source refs 参与导出收集、package ref 重写、导入安装和 GC 引用统计；旧 `identity.avatarSrc` 只由迁移层处理。实现记录见 [ZP-2026-0071](../../tasks/done/ZP-2026-0071-suite-avatar-crop-and-portability.md)。

## Non-goals

本文档不定义：

- 具体 UI 流程、按钮位置或视觉样式
- 在线市场、账号体系、云同步或远程分享协议
- 具体 zip 库或压缩算法实现
- AI provider 私有协议
- 对外发布用的独立 JSON Schema 文件和兼容性承诺细节
- 版权、授权与内容审核机制

## Invariants

长期维护时必须守住以下规则：

- 用户导入别人分享的套组不得要求改代码或重新构建应用。
- 开放桌宠包格式的本体是目录结构与 manifest；`.zpet` 只是 Z-Pet branded zip extension，图片文件、manifest JSON、外部工具和未来桌宠实验室都必须回到同一 package/import 边界。
- Portable package 必须能恢复当前套组核心表现和 suite gallery space。
- Suite 中记录的是稳定 asset ref，不是本机构建 URL 或作者私有路径。
- 系统立绘通过稳定 system asset id 恢复，系统短片分页字节随 v4 包携带。
- 短片分页纳入当前套组和恢复槽的引用回收，以 `clip-page` 用途排除出图库、头像和立绘几何。
- User assets 如果被 suite 使用，或已经加入 suite gallery space，导出时必须进入 package。
- 内置与用户套组共用 `PetSuite` 模型，只有保留身份 `default-suite` 享有内置保护。
- Gallery 不拥有 suite package；suite gallery space 记录这只桌宠拥有的可分享素材空间。
- Runtime 不读取 package、不理解 asset store。
- Import 默认创建新本地 suite，不覆盖已有 suite，不破坏 active suite。
- Export 不携带敏感凭据、本机私有路径、临时 UI 状态或未进入当前 suite gallery space 的本机全局素材。

## 维护检查点

更新本文档时，至少要核对以下事实是否仍然成立：

- `src/state/pet-preferences.ts` 是否仍是 suite library 的持久化边界。
- 是否已经引入独立 `AssetRegistry`；若有，代码位置是否补充到本文。
- 是否已经引入 app data asset store；若有，安装路径和权限边界是否仍限制在应用私有目录。
- open package 导入是否仍先 staging、校验、再安装。
- 是否仍避免让 Lab、Hatch、Agent skill 或脚本输出绕过 package validation 直接写 suite library / preferences / runtime。免 UI 导入脚本（`ops/import-zpet.mjs`）当前经共享 TS 提交管线写入，属于白名单内的运维通道；若它开始自己解析包、自己改 JSON 或对运行中实例写入，本条即被破坏。
- 外部构包 / 校验是否仍以 canonical parser 结果为唯一判定（`zpet-canonical-validation` v1 适配），没有出现第二种语言的成功规则；适配是否仍只暴露 parse + diagnose + 低敏投影，不携带 importer 私有状态。
- suite export 是否仍打包当前 suite gallery space 中的 user/imported assets；历史孤立引用是否只在兼容窗口补收并留下诊断。
- 导入、升级、恢复、Agent 和 CLI 是否都在素材安装前拒绝保留身份。
- 官网包与内置小 Z 同名、同源时是否仍创建独立、可编辑的 `imported` 用户套组。
- runtime 是否仍只消费解析后的 runtime-facing config。

## Related Docs

- `docs/product/桌宠套组产品说明.md`
- `docs/product/开放桌宠包格式.md`
- [应用内置默认桌宠边界](../state/builtin-default-pet.done.md)
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/architecture/state/pet-suite-gallery-space.done.md`
- `docs/architecture/state/preferences-state.done.md`
- `docs/architecture/assets/pet-image-manager-design.done.md`
- `docs/architecture/runtime/pet-runtime.done.md`
- `docs/architecture/state/control-surface.done.md`
- `docs/architecture/ai/ai-gateway.done.md`
