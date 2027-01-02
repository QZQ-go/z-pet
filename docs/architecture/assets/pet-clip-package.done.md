# 自定义动作短片与 v4 包协议

> 状态：done
> 维护人：qzq
> Verified: 2027-01-02
> Code-Anchor: src/suite/pet-suite-clip-manifest.ts#readManifest
> Code-Anchor: src/suite/pet-material-clip.ts#isPetClipSlotAllowed
> Code-Anchor: src/suite/pet-suite-clip-package.ts#validatePetSuiteClipBundlePixels
> Code-Anchor: src/asset-store/pet-clip-assets.ts#createRuntimePetClipReaders
> Code-Anchor: src/suite/pet-suite-clip-package-webp.ts#inspectPetClipPixels
> Code-Anchor: src/suite/pet-action-group-updates.ts#setPetActionMaterialClip

[ADR 0019](../../KB/decisions/0019-portable-pet-clips.md) 确定静息衔接与翻牌演出。应用支持[纯图 v3 与带片 v4](../../product/开放桌宠包格式.md)。内置小 Z 和导入角色从同一套组模型选材。独立作者工具的短片组装支持自由活动槽位。[Windows 与 macOS 跨机回传](../../material/reports/portable-clip-windows-2026-12-30.md)覆盖成品包和单段替换。[官网服务](../../material/reports/portable-clip-acceptance-2026-12-29.md#官网联验与后续范围)另行管理上传限额和锁定的校验器。

## 取一对可复现样包

在仓库根目录、安装开发依赖后运行。下例将小橘写入两个新目录，已有目录会拒绝覆盖。只需内存检查时省略 `--write-fixture` 及其参数。

```sh
node ops/check-pet-clip-package.mjs --fixture 3 --write-fixture ./pixel-cat-v3
node ops/check-pet-clip-package.mjs --fixture 4 --write-fixture ./pixel-cat-v4
node ops/check-pet-clip-package.mjs ./pixel-cat-v4 --pixels
```

[预检命令](../../../ops/check-pet-clip-package.mjs)只读包目录，不安装或访问用户 profile。成功输出 `ok` 和 `report`，失败返回非零退出码及 `issue.code`、`issue.path`。默认检查声明、引用、预算和 WebP 结构，`pixelValidation: "not-run"` 表示没有解码。加 `--pixels` 需要 PATH 中有 `dwebp`，逐页解码后检查有效帧与透明填充。它无法判断表演连续性或平台功耗。

[小橘样例](../../../src/suite/pet-suite-clip-package-fixture.ts)是 13 × 15 的合成图，用于验证协议。两个版本使用相同的三张立绘和同一组动作，身体点击和自动活动都指向 `break`。v4 在两份素材上补片，合计 11 页、56 帧。第三项仍然只显示立绘。需要实际观感、同图不同 ID、二创和混合备份时，按[汤圆样例](../../../examples/tangyuan/README.md)在本地从源工程重建成品。

## 从候选找到短片

顶层仍为 `format: "zpet"`。含片使用 `version: 4`，沿用 `suite.actionGroups.version: 2` 与 `suite.actionRoutes.version: 1`。旧版 v3 不能夹带 `suite.clips` 或 `clipRef`。作品自身的 `metadata.version` 独立演进。

以下分别截取样例的 `suite.actionGroups.groups[1].visual.materialPool.materials` 和 `suite.clips`。完整清单及文件由上方命令生成。

```json
[
  {"id":"yawn","assetRef":{"type":"package","assetId":"sleepy"},"enabled":true,"clipRef":{"id":"yawn","enabled":true}},
  {"id":"open-gift","assetRef":{"type":"package","assetId":"present"},"enabled":true,"clipRef":{"id":"gift","enabled":true}},
  {"id":"hold-gift","assetRef":{"type":"package","assetId":"present"},"enabled":true}
]
```

```json
{
  "yawn": {
    "kind": "idle",
    "idleSha256": "41f92669fcce4650fd7dc1d7822b6338a6c4236481f2b5a713175380d448c12d",
    "width": 13, "height": 15, "fps": 24, "frameCount": 49,
    "columns": 3, "rows": 2,
    "alignment": {"centerX": 6.5, "baselineY": 14, "scale": 1.048951048951049},
    "pages": ["yawn-0","yawn-1","yawn-2","yawn-3","yawn-4","yawn-5","yawn-6","yawn-7","yawn-8"]
  },
  "gift": {
    "kind": "flip",
    "width": 13, "height": 15, "fps": 24, "frameCount": 7,
    "columns": 3, "rows": 2,
    "alignment": {"centerX": 6.5, "baselineY": 14, "scale": 1.048951048951049},
    "pages": ["gift-0","gift-1"]
  }
}
```

- 素材 ID 在组内唯一，短片 ID 在套组内唯一。短片 ID 和页资源 ID 使用 1 至 80 个 ASCII 字符，以字母或数字开头，其后还允许 `._~-`。候选的 `enabled` 控制能否被抽中，`clipRef.enabled` 只控制是否使用短片。解绑时删除引用。多个候选可以引用一段短片，表中每段都要有归属，包括停用的绑定。
- 行为组和视觉槽均为 `free-activity` 时，允许 `idle` 与 `flip`。行为组为 `user-feedback` 且视觉槽为 `feedback-head-pat` 时，只允许 `idle`。其他组合或在摸头槽绑定 `flip` 会被包校验以 `invalid-clip-slot` 拒绝，包括已停用的绑定。摸头短片沿用触摸单句，摸头组中带 `cues` 的台词或阶段描述以 `invalid-action-text` 拒绝。
- [选材器](../../../src/runtime/pet-runtime-material-selector.ts)的 `selection` 包含本机套组、动作组、素材和来源。自动自由活动、指定素材试演，以及静息时通过 `pet-click.head` 或 `pet-click.body` 触发摸头槽，都可请求短片。共享自由活动组经点击触发时使用静图。短片起播前的资源或静息匹配检查失败时，桌面自动活动跳过，点击与蓝图试演回退同一素材的代表图。
- `idle` 必须用 `idleSha256` 声明静息源图原始文件字节的 SHA-256 小写十六进制值。匹配时 `idleMatch=true`，换图不匹配时为 `false`，保留数据供重新适配。静息图是外部系统引用时为 `null`，播放前按实际资源核对。
- `flip` 首尾姿势可以不同，禁止声明 `idleSha256`。仅翻牌演出可选填 `entryIdleSha256`，格式同上。它表示首帧与指定静息图衔接。摘要匹配且静息面就绪时原面起播，其他情况翻入首帧。两种入场都从实际末帧翻回。此提示不影响安装和 `idleMatch` 报告。
- `centerX`、`baselineY` 自帧左上角起按像素计，分别落在闭区间 [0, width]、[0, height]，可用小数。`scale` 为显示帧高与基准舞台高度之比，取值大于 0 且不超过 4。整段等比缩放，将该点对准角色基准中心和脚底。制作时检查越界、前后相邻帧、呼吸位置与首尾接缝。

## 页、时钟和预算

`pages` 为按播放顺序排列的顶层 `assets` 键。每页只出现一次，禁止复用为图库立绘、头像、裁切源或动作代表图。每页为独立静态透明 WebP，宽高分别为 `3 × width`、`2 × height`。从 0 开始按行优先，每页 6 格，页数等于 `ceil(frameCount / 6)`，最后一页空格的所有 alpha 均为 0。有效帧应同时含 alpha ≥ 128 的可点像素与低于阈值的像素。点击轮廓由接收端生成，包内不接受附加热区。

两种片段都以 24 fps 播一次。计时从首帧可见且进场完成起算，到有效帧数除以 24 秒结束，不计翻牌与末页空格。比如 49 帧用 9 页，仅播放到第 9 页第 1 格。轮廓按每帧独立的 `ceil(width × height / 8)` 字节计，帧内连续排列，不能按行向上取整。

v3 和 v4 使用[同一包预算](../../../src/suite/pet-suite-package-format.ts)。清单最多 2 MiB、2048 个资源、单项 8 MiB、总资产 512 MiB、归档 520 MiB。分页也占用资源名额。图片单边最多 4096 像素。[共享清单解析](../../../src/suite/pet-suite-clip-manifest.ts)还在分配前计算以下短片上限。

| 对象 | 实现上限 | 口径 |
| --- | ---: | --- |
| 单片 | 1440 帧 | 最长 60 秒，按 24 fps 计算 |
| 当前页和下一页 | 64 MiB | 单页像素数 × 4 × min(2, 页数)，不含 GPU 或解码器缓存 |
| 单片轮廓 | 64 MiB | 逐帧字节数 × 有效帧数 |
| 运行时轮廓缓存 | 64 MiB | LRU 缓存预算。逐出后可从原页重建，整套组片段轮廓总和不作为拒绝条件 |

## 安装、读取和再分享

1. [解析器](../../../src/suite/pet-suite-clip-manifest.ts)检查组内素材 ID、绑定与引用归属、页数和预算。v4 复用基础字段清洗规则，发现清单值会被改写或丢弃时拒绝。目录和归档均要求相对路径、声明与载荷一致，分页使用小写 `assets/`。高于 v4 的未知版本提示升级应用。
2. [安装与备份恢复](../../../src/suite/pet-suite-clip-package.ts)在第一项资产写入前核对每一页的容器、实际尺寸、有效帧和填充。WebView 从成品解码，Node [统一校验器](../../../ops/zpet-canonical-validate-core.mjs)用 [Photon](../../../ops/decode-pet-clip-page.mjs) 解码，随包构建内联 WebAssembly。单独的目录诊断可选用 `dwebp` 复核。禁止从包中接受点击掩码。
3. [安装事务](./pet-suite-package-and-asset-store.done.md)将页映射为本机资产，补全图库时排除分页。按装好后的引用再算一次导出预算。若仅生成头像会超限，则不加可选头像。原内容仍超限时撤销本次资产，不提交一个无法继续分享的套组。
4. [资产读取](../../../src/asset-store/pet-clip-assets.ts)先核对分页快照的地址和内容摘要。准备时只解码起播页，默认是首页，指定句首试演时是该句起点所在页。开播后预读下一页。缓存未命中时从同一位图提取本页轮廓。轮廓按内容摘要缓存，最多 256 项且不超过 64 MiB。失效、重启或换窗后可由原始页重建。
5. [导出](../../../src/suite/pet-suite-package-export.ts)将本机引用转回包内 ID，重建本机自动生成的图库键，保留作者自定义键。系统短片也带齐分页。停用、待适配的短片仍随包带走。个人开关、运行进度、缓存和私有记忆不随包导出。当前库和升级恢复槽均参与引用统计，解除绑定后由后续回收清理无引用页。

[绑定与选材](../runtime/pet-action-group-contract.done.md)、[备份](../state/app-backup.done.md)和[制作流程](./zpet-hatch-authoring-pipeline.done.md)分别维护各自的边界。
