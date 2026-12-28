# 自定义动作短片与 v4 包协议

> 状态：doing
> 维护人：qzq
> Verified: 2026-12-29
> Code-Anchor: src/suite/pet-suite-clip-package.ts#validatePetSuiteClipPackage
> Code-Anchor: src/suite/pet-suite-clip-package-webp.ts#inspectPetClipPixels
> Code-Anchor: src/suite/pet-action-group-updates.ts#setPetActionMaterialClip

[ADR 0019](../../KB/decisions/0019-portable-pet-clips.md) 确定两种衔接方式。当前已实现本机素材身份、短片引用、运行时选材结果及**开发用目录预检**。正式安装、导出和发现仍使用 [v3](../../product/开放桌宠包格式.md)，桌面视频仍来自内置小 Z。后续接线与验收见 [0231.5](../../tasks/ready/ZP-2026-0231.5-clip-playback-and-preview.md) 和 [0231.6](../../tasks/doing/ZP-2026-0231.6-portable-clip-packages.md)。

## 取一对可复现样包

在仓库根目录、安装开发依赖后运行。下例将小橘写入两个新目录，已有目录会拒绝覆盖。只需内存检查时省略 `--write-fixture` 及其参数。

```sh
node ops/check-pet-clip-package.mjs --fixture 3 --write-fixture ./pixel-cat-v3
node ops/check-pet-clip-package.mjs --fixture 4 --write-fixture ./pixel-cat-v4
node ops/check-pet-clip-package.mjs ./pixel-cat-v4 --pixels
```

[预检命令](../../../ops/check-pet-clip-package.mjs)只读包目录，不安装或访问用户 profile。成功输出 `ok` 和 `report`，失败返回非零退出码及 `issue.code`、`issue.path`。默认检查声明、引用、预算和 WebP 结构，`pixelValidation: "not-run"` 表示没有解码。加 `--pixels` 需要 PATH 中有 `dwebp`，逐页解码后检查有效帧与透明填充。它无法判断表演连续性或平台功耗。

[小橘样例](../../../src/suite/pet-suite-clip-package-fixture.ts)是 13 × 15 的合成图，用于验证协议。两个版本使用相同的三张立绘和同一组动作，身体点击和自动活动都指向 `break`。v4 在两份素材上补片，合计 11 页、56 帧。第三项仍然只显示立绘。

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
    "alignment": {"centerX": 6.5, "baselineY": 14, "scale": 1},
    "pages": ["yawn-0","yawn-1","yawn-2","yawn-3","yawn-4","yawn-5","yawn-6","yawn-7","yawn-8"]
  },
  "gift": {
    "kind": "flip",
    "width": 13, "height": 15, "fps": 24, "frameCount": 7,
    "columns": 3, "rows": 2,
    "alignment": {"centerX": 6.5, "baselineY": 14, "scale": 1},
    "pages": ["gift-0","gift-1"]
  }
}
```

- 素材 ID 在组内唯一，短片 ID 在套组内唯一。短片 ID 和页资源 ID 使用 1 至 80 个 ASCII 字符，以字母或数字开头，其后还允许 `._~-`。候选的 `enabled` 控制能否被抽中，`clipRef.enabled` 只控制是否使用短片。解绑时删除引用。多个候选可以引用一段短片，表中每段都要有归属，包括停用的绑定。
- 首版限定行为组和视觉槽均为 `free-activity`。桌面按实际触发来源决定表现。[选材器](../../../src/runtime/pet-runtime-material-selector.ts)的 `selection` 带本机套组、组、素材、来源。自动活动和指定试演可得到 `clip-candidate`，其余情况返回 `static` 和原因。候选资格不代表资源就绪或已经播出。
- `idle` 必须声明静息源图原始文件字节的 SHA-256 小写十六进制值。匹配时 `idleMatch=true`，换图不匹配时为 `false`，保留数据供重新适配。静息图是外部系统引用时为 `null`，播放前按实际资源核对。未确认匹配时只能使用静图。`flip` 不允许该字段，首尾姿势可以不同。
- `centerX`、`baselineY` 自帧左上角起按像素计，分别落在闭区间 [0, width]、[0, height]，可用小数。`scale` 为显示帧高与基准舞台高度之比，取值大于 0 且不超过 4。整段等比缩放，将该点对准角色基准中心和脚底。制作时检查越界、前后相邻帧、呼吸位置与首尾接缝。

## 页、时钟和预算

`pages` 为按播放顺序排列的顶层 `assets` 键。每页只出现一次，禁止复用为图库立绘、头像、裁切源或动作代表图。每页为独立静态透明 WebP，宽高分别为 `3 × width`、`2 × height`。从 0 开始按行优先，每页 6 格，页数等于 `ceil(frameCount / 6)`，最后一页空格的所有 alpha 均为 0。有效帧应同时含 alpha ≥ 128 的可点像素与低于阈值的像素。点击轮廓由接收端生成，包内不接受附加热区。

两种片段都以 24 fps 播一次。计时从首帧可见且进场完成起算，到有效帧数除以 24 秒结束，不计翻牌与末页空格。比如 49 帧用 9 页，仅播放到第 9 页第 1 格。轮廓按每帧独立的 `ceil(width × height / 8)` 字节计，帧内连续排列，不能按行向上取整。

[开发预检](../../../src/suite/pet-suite-clip-package.ts)沿用[包的文件和归档限制](../../../src/suite/pet-suite-package-format.ts)，另设以下试验上限。它们是分配前的预算，尚需在正式安装和双平台播放测量后确定发布值。

| 对象 | 预检上限 | 口径 |
| --- | ---: | --- |
| 单片 | 240 帧 | 最长 10 秒。5 秒为常用制作规格 |
| 当前页和下一页 | 64 MiB | 单页像素数 × 4 × min(2, 页数)，不含 GPU 或解码器缓存 |
| 单片轮廓 | 16 MiB | 逐帧字节数 × 有效帧数 |
| 整包轮廓 | 64 MiB | 所有片段轮廓之和 |

在解码前拒绝引用不全、重复归属、非法角色、超限及尺寸不符。v4 复用 v3 校验其余套组声明，并检查是否会丢字段或改写值。预检不能作为安装回执。安装事务、分页存储、跨机分享和恢复的交付条件由 [0231.6](../../tasks/doing/ZP-2026-0231.6-portable-clip-packages.md) 维护。
