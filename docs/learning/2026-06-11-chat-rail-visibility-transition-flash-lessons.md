# 聊天 rail 切换左上残影复盘

> 当前事实来源：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`
> 当前对应代码路径：`src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-app.ts`、`src/styles/chat.css`、`src/styles-chat.test.ts`
> 提示：本文记录一次 CSS 动画问题排查；进入实现前仍以当前代码和样式契约测试为准。

## 背景

聊天窗口的 `rail-stage` 布局中，左侧 rail 通过单按钮在「桌宠陪伴」和「聊天记录」两个面板之间切换。

最初为了让切换更丝滑，只改 CSS 动画，不改变按钮数量和 DOM 结构。随后用户观察到：每次点击切换按钮时，旧面板内容会在窗口左上方闪现一帧。例如当前在「桌宠陪伴」时，点击切到「聊天记录」会看到「桌宠陪伴」相关内容短暂闪到左上。

## 根因

问题不是渲染重复，也不是状态机重复挂载，而是 CSS 隐藏态的组合导致旧面板被浏览器短暂绘制：

```css
.pet-chat-history__stage-panel[aria-hidden="true"],
.pet-chat-history__section[aria-hidden="true"] {
  position: absolute;
  inset: auto;
  visibility: hidden;
  opacity: 0;
  transform: ...;
}
```

旧样式还把 `visibility` 放进了 transition：

```css
transition: opacity ...,
  transform ...,
  visibility ...;
```

`visibility` 参与 transition 时，浏览器通常会延迟到过渡结束才真正切到 `hidden`。切换瞬间旧面板已经被改成 `position: absolute`，但还没有真正不可见，于是会在新的绝对定位位置被画出一小段时间，看起来像左上角残影。

## 修复原则

对于会在隐藏态改变定位方式的面板：

- `visibility` 必须立即生效；
- 不能给 `visibility` 配 transition duration；
- 可动画的只应是 `opacity` 和 `transform`；
- 隐藏面板还应保持 `pointer-events: none`，避免不可见层抢点击。

这次保留了单按钮交互和现有 DOM，只调整 CSS：

```css
transition:
  opacity 200ms ease,
  transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
```

隐藏态仍然可以用轻微方向感：

```css
transform: translateX(var(--pet-chat-rail-panel-hidden-x, 0)) translateY(4px) scale(0.985);
```

但不能让 `visibility` 跟着过渡。

## 排查方法

这类一帧闪现很容易肉眼确认但难以靠最终态截图复现。有效的验证方式是点击后短延迟采样，例如 20ms：

- 旧面板应立即是 `visibility: hidden`；
- 旧面板应是 `opacity: 0`；
- 旧面板应是 `pointer-events: none`；
- 新面板应是 `visibility: visible`。

本次浏览器采样确认：切换后 20ms，旧面板虽然几何位置仍会短暂落在左上附近，但已经 `visibility:hidden / opacity:0 / pointer-events:none`，因此不会再被绘制出来。

## 回归护栏

`src/styles-chat.test.ts` 增加契约：

- `.pet-chat-history__section` 不能 transition `visibility`；
- `.pet-chat-history__stage-panel` 不能 transition `visibility`；
- rail 面板隐藏态仍然必须设置 `visibility: hidden`、`opacity: 0`、`pointer-events: none`。

这样后续如果有人把 `visibility` transition 加回来，样式测试会直接失败。

## 验证

修复后验证：

```bash
npx vitest run src/styles-chat.test.ts src/chat/pet-chat-app.test.ts src/chat/pet-chat-layout-variant.test.ts
npm run build
```

结果：

- 相关测试通过
- 生产构建通过
- 浏览器手动切换确认左上残影消失

## 一句话总结

当隐藏态会改变 `position` 或几何位置时，不要 transition `visibility`；让可见性立即切断，只把动效交给 `opacity` 和 `transform`。
