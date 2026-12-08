# Shijima-Qt 图片桌宠运行时源码研究

核对日期：2026-12-07。源码基线：[`pixelomer/Shijima-Qt` `57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63`](https://github.com/pixelomer/Shijima-Qt/commit/57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63)。研究范围为 Qt 桌面宿主、Shimeji 行为引擎、逐帧图片加载与缓存、窗口绘制和项目维护状态。未构建或运行该项目，因此不报告实测 CPU、GPU、内存或电量。

## 结论

Shijima-Qt 是四条候选路线中最传统的原生图片桌宠实现。Qt 主线程以 10 ms 系统 timer 驱动每只角色的行为状态步进，只有当前帧名或窗口绘制偏移发生变化时才请求重绘。`QPainter` 绘制缓存后的 `QImage`，不使用 WebView、CSS 动画或 GPU 场景图。这种“行为时钟持续、图片只在帧变化时重绘”的分离方式值得对照 z-pet 的高频 idle 驱动。

素材机制沿用 Shimeji 包模型，以 `behaviors.xml`、`actions.xml` 和命名 PNG 帧描述动作与行为。单帧首次出现时按路径惰性解码，裁掉透明外边距，预先生成镜像图和 Linux 窗口 mask，并保存在进程级 `QMap`。它将作者资产格式、行为解释器和跨平台绘制层组合得很直接，代价是每角色多窗口、Qt 主循环、旧格式兼容及平台窗口行为都进入运行时维护面。

项目已由作者于 2026-04-29 归档。README 明确将 Qt 描述为不合适的框架，指出跨平台适配积累了难维护的 hack。因而本报告把它视为原生图片渲染与 Shimeji 资产模型案例，不将其产品生命周期或运行性能视作推荐结论。

## 运行时结构

主程序由 `ShijimaManager` 创建一个 `ShijimaWidget` 对应一只桌宠。管理器注册 Shimeji 行为模板，启动 `m_mascotTimer`，并由 `timerEvent()` 把 timer 事件转发给 `tick()`。当前常量 `SHIJIMAQT_SUBTICK_COUNT` 为 4，初始化以 `startTimer(40 / SHIJIMAQT_SUBTICK_COUNT)` 即 10 ms 调度。每个角色在管理器 tick 中调用其 libshijima mascot 的 `tick()`，再读取新的活动帧和锚点。

`ShijimaWidget::tick()` 每次都会执行行为模拟与 `updateOffsets()`。只有活动 PNG 名称变化或图像位置、比例等绘制偏移变化时才调用 `repaint()` 和 `update()`。Qt 的 `paintEvent()` 则读取活动资产并用 `QPainter::drawImage()` 完成绘制。由此源码能证明逻辑模拟以约 100 Hz 的 timer 频率轮询、绘制提交受状态变化约束，不能据此推断每秒实际显示 100 张帧，也不能推出比 WebView 更省电。

默认全屏宠物窗口是无边框、透明、置顶且不激活焦点的 Qt widget。macOS 的平台 widget 构造路径与其他系统不同。Linux 可在平台能力满足时使用 alpha mask 实现不规则窗口形状。每个窗口根据当前帧尺寸、anchor、屏幕边界与 scale 改变自身尺寸和位置，桌宠移动主要表现为原生窗口移动，而不是在大画布内更新 DOM 元素。

## 图片装配与缓存

- 外部角色按 `<name>.mascot/behaviors.xml`、`actions.xml`、`img/*.png` 组织。`MascotData` 在载入时读取两份 XML 并先用 `shijima::parser` 校验，再枚举 PNG 文件，生成管理器列表预览。
- Shimeji 引擎状态中的活动帧名称是图片文件名。`ShijimaWidget::getActiveAsset()` 根据 `imgRoot` 和帧名构造路径，请求共享 `AssetLoader`。
- `AssetLoader::loadAsset()` 以清洗后的完整路径作为 key，首次请求时同步执行 `QImage::load()` 或内置资源解码，此后复用缓存对象。缓存跨角色窗口共享，但按显式 `unloadAssets(root)` 释放，角色重新载入时执行该操作。
- `Asset::setImage()` 保留原始尺寸，扫描 alpha 得到非透明 bounding rect，只保存裁切后的像素图，同时构造水平镜像版本。Linux 还缓存正反两个 bitmap mask。
- 这降低了逐帧重复解码和透明边缘空白参与绘制的成本。另一方面，所有已经访问过的不同帧都可能留在进程级缓存中，未见 LRU、容量上限或按最近活动帧淘汰逻辑。角色素材帧很多或多角色轮换时，缓存上限与释放策略是需要验证的代价。

动作表现不由 Shijima-Qt 前端代码自建模板系统，而由 `libshijima` 读取 XML 定义的动作与行为。运行时将行为系统给出的活动帧映射到 PNG 文件，缺失帧行为、动作组合等语义归属于该引擎及其包契约。现有主仓代码能够确认 XML 解析入口和图片消费方式，本轮没有逐项审计子模块内部的行为选择算法。

## 优势与代价

### 源码可证的优势

- **模拟与重绘解耦。** 高频行为步进不会无条件触发图片重绘，绘制只在帧或绘制几何改变时请求。
- **按需解码并复用帧。** 文件名就是帧标识，热点帧无须每次状态切换都重新解码。
- **图片几何信息复用。** 原始边界、alpha 裁切、镜像和 Linux mask 在装载阶段得到，可用于绘制、翻面和窗口形状。
- **资产作者可使用成熟的 Shimeji 行为格式。** 角色通过 XML 与 PNG 目录组合，避免将角色行为硬编码在桌面宿主。
- **绘制链路短。** 原生控件、QImage 与 QPainter 之间没有浏览器 DOM、样式动画与宿主 IPC。

### 结构成本与证据限制

- **timer 仍持续唤醒。** 即使稳定帧或静止状态，管理器仍按 10 ms 周期向所有宠物调用 `tick()`。代码没有显示基于静止状态暂停模拟时钟的机制。它可能是行为模型保持响应所需，但对低唤醒目标未必理想。
- **多宠成本按角色增长。** 管理器统一 tick 列表中的角色，窗口也是每宠一个。源码未显示依据屏幕可见性、后台状态或角色距离降低某宠频率的调度策略。
- **首帧资源解码在取用路径。** 首次 `loadAsset()` 同步读图，帧切换首次命中某张图时可能把解码开销带到 tick / paint 路径。源码未显示预热队列或异步解码。
- **缓存可能随接触过的帧集增长。** 缓存按角色重新载入时显式释放，普通运行期间没有可见的容量策略。
- **跨平台窗口适配带来维护负担。** README 记录项目因 Qt 平台 hack 难以维护并最终归档。这是项目作者给出的维护经验，不等于 Qt 本身普遍不可用。
- **项目已停更。** 上游主仓只读，报告结论固定于上述提交，不能代表后续 Shijima 分支或其他 Shimeji 实现。

## 对 z-pet 架构讨论的参考

这份源码最适合支撑两项针对性试验。第一，将“状态/行为更新频率”和“视觉帧提交频率”拆成可分别观察的量，比较 z-pet idle 动画交给 CSS/Web Animations 后的 WebKit 回调数与系统能源指标。Shijima-Qt 只证明原生项目采取这种分层，并未证明替换渲染层必然节能。第二，检查 z-pet 热点素材缓存的复用与生命周期，并将首次加载、透明度 hit-test、镜像和几何预处理的成本分开计量。Shijima-Qt 的 alpha 裁切可作为资源预处理参考，但 z-pet 仍需让图像渲染、像素命中测试和透明窗口几何共享一致的源图合同。

不宜直接复制其 10 ms 全局 tick 或每宠原生窗口模型。z-pet 的调度器处理的是有优先级、抢占、停留和动作交接的语义动作，不能简单替换为 Shimeji XML 状态机。若实验考虑原生逐帧渲染，也要同时计入双平台窗口命中、透明度、缩放和桌宠套组/动作编辑兼容成本。

本文是源码调查记录，不形成产品承诺、架构决定或性能预算。对比讨论应同时阅读 [轻量运行时架构讨论稿](./pet-lightweight-runtime-architecture-2026-12-07.md)、[CrossPet 轻量运行时研究](./crosspet-lightweight-pet-runtime-research-2026-12-07.md)、[NekoAI 图片桌宠运行时研究](./nekoai-sprite-pet-runtime-research-2026-12-07.md) 与 [VPet 原生序列帧运行时研究](./vpet-native-sprite-runtime-research-2026-12-07.md)。

## 固定源码锚点

- [`ShijimaManager.cc`](https://github.com/pixelomer/Shijima-Qt/blob/57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63/ShijimaManager.cc)：`SHIJIMAQT_SUBTICK_COUNT`、构造期间 `startTimer()`、`timerEvent()`、`tick()`。
- [`ShijimaWidget.cc`](https://github.com/pixelomer/Shijima-Qt/blob/57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63/ShijimaWidget.cc)：`getActiveAsset()`、`paintEvent()`、`updateOffsets()`、`tick()`。
- [`AssetLoader.cc`](https://github.com/pixelomer/Shijima-Qt/blob/57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63/AssetLoader.cc)：`loadAsset()`、`unloadAssets()`。
- [`Asset.cc`](https://github.com/pixelomer/Shijima-Qt/blob/57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63/Asset.cc)：`getRectForImage()`、`setImage()`。
- [`MascotData.cc`](https://github.com/pixelomer/Shijima-Qt/blob/57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63/MascotData.cc)：`MascotData()`、`unloadCache()`。
- [`README.md`](https://github.com/pixelomer/Shijima-Qt/blob/57723f1d7a4ea4a32e5fbb90deb7febc0dd49f63/README.md)：维护者归档说明与框架维护反馈。
