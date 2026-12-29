ID: ZP-2026-0230
Kind: feature
Title: 小 Z 在桌面自由活动中穿插三段短片
Created: 2026-12-26
Updated: 2026-12-26
Scope: desktop-pet, pet-runtime, WebView

# 小 Z 在桌面自由活动中穿插三段短片

维护者试看片后选用每页 6 帧、每秒 24 帧，认可提前制作点击轮廓，优先让内置小 Z 在真实桌面上演起来。[架构调查](../../material/reports/free-activity-motion-architecture-2026-12-26.md)中涉及其他套组、导入协议、道具分层和性能调优的部分留待有实际需求时再做。

## 交付与复现

用 `npm run dev:pet:agent` 启动隔离 WebView。默认小 Z 在正常功耗下待机约 8 至 12 秒，第一次自由活动打瞌睡。之后每三次普通活动穿插一段，依次吃冰棍、伸懒腰、打瞌睡。单段 5 秒。换宠、改掉默认活动绑定或启用低功耗后回到普通活动。行为和命中细节见[桌宠运行时](https://github.com/QZQ-go/z-pet/blob/299fdaeb82e79cb4ddc5e5ee09aa9d657bbb4b95/docs/architecture/runtime/pet-runtime.done.md#桌面小-z-的自由活动短片)。

复核时可以等小 Z 伸懒腰，点抬高的手，或在打瞌睡时拖走。靠近动作边缘时，原生窗口切换仍受既有指针采样间隔影响。

## 2026-12-26 收尾记录

- 素材共约 23 MiB。逐像素比对实际导出的 60 张 WebP 与解压后的三份遮罩，360 帧与 alpha ≥ 128 的结果一致。
- macOS 隔离 Tauri 覆盖层按正常时序运行，观察到三段动作各自的 0 至 119 帧，普通活动按原有顺序穿插。用临时探针向卡片派发点击，冰棍演出中透明角落没有触发反馈，头部点击接管动作，旧画面留在翻走的一面。
- Chromium 在 1100 × 760、820 × 620、560 × 420 验证可见状态。缩短普通活动等待时间，保留真实播放速度。伸懒腰第 48 帧抬手处可点，待机图同一点透明。拖动打断打瞌睡，松开后无残留画布。观察日志和截图仅在本机 `local/free-activity-motion-study/qa/` 临时保留。
- 播放时序、解码失败、取消、命中、选宠与调度回归测试分别在 `pet-clip-player.test.ts`、`pet-hit-test.test.ts`、`xiaoz-clips.test.ts` 和 `pet-runtime.test.ts`。此次没有 Windows 实机、跨窗口物理点击穿透或长期功耗测量。

## 2026-12-29 片长调整

吃冰棍原片按首尾同帧生成，第 90 帧之后是为回到持物姿势而举回嘴边再舔一口。维护者确认翻牌演出不必回到首帧，成品截为前 90 帧（15 页，3.75 秒），停在缩肩发抖后翻回待机。上文「单段 5 秒」对吃冰棍不再成立，另两段不变。当前事实见[运行时短片](../../architecture/runtime/pet-runtime.done.md#自由活动短片)，取舍见 [ADR 0019](../../KB/decisions/0019-portable-pet-clips.md)。
