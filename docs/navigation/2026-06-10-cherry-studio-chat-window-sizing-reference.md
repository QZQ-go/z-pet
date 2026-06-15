# Cherry Studio Chat Window Sizing Reference

> 类型：navigation research report
> 调查日期：2026-06-10
> 适用范围：为 `z-pet` 聊天窗口尺寸、侧栏比例、消息字号和 composer 密度打磨提供成熟桌面聊天产品参考
> 状态：research

## 结论摘要

Cherry Studio 的聊天窗口设计不是靠大面积留白或大字号营造“现代感”，而是使用成熟桌面聊天客户端的高密度工作台语言：

- 主窗口以 `960 x 600` 作为最小 / 默认基准，再记住用户上次窗口尺寸；
- 左侧全局导航约 `200px`，聊天话题侧栏约 `275px`，窄宽度下降到 `210px`；
- 全局正文默认 `14px / 1.6`；
- 消息正文默认偏好 `14px`，输入框同样使用该字号；
- 会话列表标题 `13px`，预览 `12px`，时间 `11px`；
- composer 默认 2 行，textarea 行高 `1.4`，外层圆角约 `17px`，底部工具条高度约 `40px`。

对 `z-pet` 的判断是：**字号层面已经接近 Cherry Studio；真正需要校准的是窗口尺寸策略、侧栏比例和桌宠舞台展开后的宽度控制。**

由于 `z-pet` 的聊天窗口要承载 embedded 桌宠舞台，而 Cherry Studio 不承载桌宠舞台，后续不应硬抄 Cherry Studio 像素。更合适的规则是：以 Cherry Studio 的成熟密度为基准，在需要容纳桌宠舞台、触摸反馈和动作表现的区域允许约 10% 的尺寸余量；消息正文、列表字号和输入字号不随意放大。

## 调查来源

本次调查使用 Cherry Studio 当前源码只读分析，并对照 `z-pet` 当前聊天窗口实现。

Cherry Studio 源码：

- 仓库：`https://github.com/CherryHQ/cherry-studio`
- 本地调查副本：`/tmp/cherry-studio-research`
- 调查 HEAD：`a0f744f`
- HEAD 日期：2026-06-09
- `package.json` 版本：`2.0.0-dev`

重点查看文件：

- `/tmp/cherry-studio-research/src/main/services/MainWindowService.ts`
- `/tmp/cherry-studio-research/src/main/core/window/windowRegistry.ts`
- `/tmp/cherry-studio-research/src/shared/config/constant.ts`
- `/tmp/cherry-studio-research/src/renderer/assets/styles/responsive.css`
- `/tmp/cherry-studio-research/src/renderer/assets/styles/index.css`
- `/tmp/cherry-studio-research/src/renderer/pages/home/HomePage.tsx`
- `/tmp/cherry-studio-research/src/renderer/pages/home/Chat.tsx`
- `/tmp/cherry-studio-research/src/renderer/pages/home/Tabs/index.tsx`
- `/tmp/cherry-studio-research/src/renderer/pages/home/Tabs/components/Topics.tsx`
- `/tmp/cherry-studio-research/src/renderer/pages/home/Messages/Message.tsx`
- `/tmp/cherry-studio-research/src/renderer/pages/home/Inputbar/components/InputbarCore.tsx`
- `/tmp/cherry-studio-research/src/shared/data/preference/preferenceSchemas.ts`

`z-pet` 对照文件：

- `docs/README.md`
- `docs/design/ui-north-star.md`
- `docs/design/chat-window-ui-design.md`
- `src/shell/pet-chat-window.ts`
- `src/shell/pet-chat-window.test.ts`
- `src/styles/tokens.css`
- `src/styles/app-shell.css`
- `src/styles/chat.css`

## Cherry Studio 窗口尺寸逻辑

Cherry Studio 主窗口使用普通桌面工作台窗口心智。它的关键尺寸常量在 `src/shared/config/constant.ts`：

```ts
export const MIN_WINDOW_WIDTH = 960
export const SECOND_MIN_WINDOW_WIDTH = 520
export const MIN_WINDOW_HEIGHT = 600
```

主窗口 registry 中把 main window 的 `width`、`height`、`minWidth`、`minHeight` 都设置为 `MIN_WINDOW_WIDTH` / `MIN_WINDOW_HEIGHT`。`MainWindowService` 再使用 `electron-window-state`：

- 初次打开使用 `960 x 600`；
- 用户调整窗口后，后续打开复用上次 `x / y / width / height`；
- 不是每次按屏幕比例重新计算；
- 当聊天侧栏隐藏时，renderer 会把窗口最小宽度切到 `SECOND_MIN_WINDOW_WIDTH = 520`，侧栏展开时恢复 `960`。

这说明 Cherry Studio 把 `960 x 600` 视为“成熟桌面聊天主表面”的最低稳定尺寸，而不是把默认窗口做得很大。

### 对 z-pet 的启发

`z-pet` 当前 `src/shell/pet-chat-window.ts` 已经改成屏幕比例策略：

- fallback `980 x 632`；
- 1440x900 下测试期望 `979 x 632`；
- 最小 `760 x 500`；
- 最大 `1120 x 820`；
- 宽度取可用屏幕 `0.68`；
- 目标比例 `1.55`。

这与 `docs/design/chat-window-ui-design.md` 里仍写的“默认约 `840 x 540`，上限约 `980 x 820`”发生漂移。

后续应重新校准这条策略：如果对标 Cherry Studio，默认窗口不宜继续自动冲到接近 `1120`；但考虑 `z-pet` 有桌宠舞台，默认可以比 Cherry Studio 的 `960 x 600` 略宽略高，约 10% 余量是合理上限。

## Cherry Studio 侧栏比例

Cherry Studio 侧栏分两层：

1. app-level navbar / sidebar：默认 `--sidebar-width: 200px`；
2. home chat 的 topic / assistants panel：默认 `--assistants-width: 275px`，同值也用于 `--topic-list-width`；
3. 当 viewport 宽度小于 `1080px` 时，`--assistants-width` 和 `--topic-list-width` 降为 `210px`。

Home page 的布局是：

```text
Navbar
ContentContainer
  HomeTabs width: var(--assistants-width)
  Chat flex: 1
```

因此在最小 `960px` 主窗口中，如果使用左 navbar，`200 + 275` 会给主聊天区留下约 `485px`；在窄宽度时侧栏降到 `210px`，避免主聊天区过窄。

### 对 z-pet 的启发

`z-pet` 当前没有 Cherry Studio 那种 app-level 200px 全局导航，聊天窗口只有会话 / 桌宠 rail + 聊天区：

- 历史 rail：`clamp(236px, 24vw, 268px)`；
- 桌宠舞台 rail：`clamp(320px, 26vw, 360px)`；
- 折叠态为 `0px`。

历史 rail 当前已经略小于 Cherry Studio 的 `275px`，这有利于小窗保留聊天区；桌宠舞台 rail 比 Cherry Studio 话题侧栏大很多，这是产品差异而非错误。但如果默认窗口只有 960-1000px，舞台 rail 不宜继续占到 360px，否则主聊天区会显得被挤压。

建议后续使用比例而不是单个固定值判断：

- 历史 rail 保持在窗口宽度的约 25%-28%；
- 桌宠舞台 rail 控制在约 31%-34%；
- 默认窗口下历史 rail 可落在 `260-275px`；
- 默认窗口下桌宠舞台 rail 可落在 `330-350px`，但不要超过主聊天区宽度的视觉重心。

## Cherry Studio 字号与密度

Cherry Studio 全局 body：

```css
body {
  font-size: 14px;
  line-height: 1.6;
}
```

聊天消息字号来自偏好 schema：

```ts
'chat.message.font_size': 14
```

消息组件把该字号应用到 `.message-content-container`，默认消息风格是 `plain` 而不是气泡：

- message 外层是整行块，`width: 100%`；
- message 外层 padding 约 `10px`；
- 正文内容从头像 / header 后缩进约 `46px`；
- 正文字号默认 `14px`。

话题列表：

- item padding：`7px 12px`；
- item 字号：`13px`；
- title 字号：`13px`；
- prompt / preview：`12px`；
- time：`11px`；
- header icon button：`32px`。

composer：

- textarea `rows={2}`；
- `autoSize` 为 `minRows: 2, maxRows: 20`；
- textarea 行高 `1.4`；
- textarea 字号使用 message font size，默认 `14px`；
- 输入区容器 border `0.5px`，圆角 `17px`；
- 容器顶部 padding `8px`；
- bottom bar padding `5px 8px`，高度 `40px`；
- 外层底部 padding `18px`。

### 对 z-pet 的启发

`z-pet` 当前聊天字号已经与 Cherry Studio 很接近：

- 消息气泡：`14px / 1.46`；
- 气泡 padding：`8px 11px`；
- 消息 gap：`9px`；
- composer textarea：`14px / 1.4`，最小 `52px`，最大 `132px`；
- 顶部身份区：头像 `32px`，名称 `18px`，摘要 `12px`；
- 会话标题约 `12.5px`，摘要 `12px`。

因此后续不建议把正文、输入框和会话列表整体放大 10%。`z-pet` 的 10% 余量应主要给窗口、rail、桌宠舞台 frame 和舞台留白，而不是给文字。

## z-pet 对标规则

后续聊天窗口打磨建议采用以下规则：

1. **Cherry Studio 是密度基准，不是像素模板。**
   `z-pet` 仍是 companion chat，不能把桌宠舞台硬塞进 Cherry Studio 的纯聊天工作台尺寸里。

2. **默认窗口以 960x600 为成熟聊天基线，允许约 10% 余量。**
   推荐目标区间约 `1000-1060px` 宽、`620-660px` 高，而不是继续随屏幕冲到 `1120px`。

3. **历史侧栏接近 Cherry Studio，桌宠舞台只适度加宽。**
   历史 rail 目标约 `260-275px`；桌宠舞台 rail 目标约 `330-350px`。桌宠舞台比 Cherry Studio 侧栏大是合理的，但不应压缩主聊天区到只剩窄列。

4. **文字不做 10% 放大。**
   主消息和 composer 保持 `14px`；会话标题保持 `13px` 左右；时间和弱信息保持 `11-12px`。

5. **composer 保持底部输入栏，而不是大卡片。**
   可以参考 Cherry Studio 的 2 行 textarea + 40px bottom bar，`z-pet` 当前 `52px` textarea 高度是可接受的，但外层阴影和圆角需要避免显得过重。

6. **文档必须先修正当前实现事实。**
   `docs/design/chat-window-ui-design.md` 里关于默认窗口 `840 x 540` 的描述已过时；实现稳定后应回填。

## 推荐目标数值

这些不是最终实现承诺，而是下一步 development 计划的候选标尺：

| 项目 | Cherry Studio | z-pet 当前 | z-pet 推荐方向 |
| --- | --- | --- | --- |
| 默认窗口 | `960 x 600` | 1440x900 下 `979 x 632`，最大 `1120 x 820` | 约 `1040 x 640`，保留 960x600 基线 + 桌宠余量 |
| 最小窗口 | `960 x 600`，侧栏隐藏时 `520 x 600` | `760 x 500` | 保留 `760 x 500` 或小幅提高到 `800 x 520`，需验证折叠态 |
| 历史侧栏 | `275px`，窄时 `210px` | `236-268px` | `252-276px` |
| 桌宠舞台侧栏 | 无 | `320-360px` | `328-352px`，按窗口比例约 31%-34% |
| 主消息字号 | `14px` | `14px / 1.46` | 保持 |
| 输入字号 | `14px` | `14px / 1.4` | 保持 |
| 会话标题 | `13px` | `12.5px` | 可微调到 `13px` |
| 会话预览 | `12px` | `12px` | 保持 |
| 时间 / 弱信息 | `11px` | 多数 `11-12px` | 保持 |

## 后续验证问题

- 默认 `1040 x 640` 是否在 macOS 13/14 英寸笔记本上显得过大？
- 桌宠舞台展开时，主聊天区最小可读宽度应不低于多少？
- `760 x 500` 最小窗口是否仍能承载舞台态，还是应把舞台态在小窗下自动折叠？
- 当前 composer 阴影、圆角和 padding 是否比 Cherry Studio 更“浮卡片化”？
- 会话栏当前没有预览二级文本常驻，是否需要为了成熟聊天心智补回 preview / time 的紧凑层级？
