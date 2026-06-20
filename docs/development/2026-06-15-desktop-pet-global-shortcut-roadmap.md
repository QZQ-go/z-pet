# Desktop Pet Global Shortcut Roadmap

> 类型：development task plan
> 创建日期：2026-06-15
> 状态：active（macOS 与 Windows smoke 按当前交付口径完成；控制台高级页已展示当前快捷键，剩余为归档收尾）
> 长期事实源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/state/control-surface.done.md`
> 外部参考：Tauri v2 `global-shortcut` plugin documentation

## 背景

当前主桌宠窗口默认 `alwaysOnTop: true`。这符合桌宠“常驻陪伴”的产品形态，但用户办公时会遇到一个真实打扰：桌宠始终浮在所有窗口上方，可能遮挡文档、表格或浏览器内容。

项目已经有系统级常驻入口承接显示 / 隐藏桌宠：

- 系统菜单栏 / 托盘菜单能显示或隐藏当前桌宠 Presence；
- Rust Host Shell 已维护 `visible`、`hidden-by-user`、`hidden-by-chat-handoff`；
- 聊天 handoff 会把桌面主窗口隐藏为聊天态 companion stage，并通过 presence reason 避免覆盖用户显式隐藏意图。

因此快捷键不应绕过这套语义直接在前端调用 `window.hide()`。正确方向是：在 Host Shell 层注册全局快捷键，并复用现有 shell presence action。

## 快捷键选择

MVP 默认快捷键：

```text
CommandOrControl+Alt+P
```

平台展示文案：

| 平台 | 展示文案 | Tauri shortcut token |
| --- | --- | --- |
| macOS | `Cmd+Option+P` | `CommandOrControl+Alt+P` 或 Rust 侧 `Super+Alt+KeyP` |
| Windows / Linux | `Ctrl+Alt+P` | `CommandOrControl+Alt+P` 或 Rust 侧 `Control+Alt+KeyP` |

选择理由：

- `P` 对应 pet，记忆成本低。
- 比 `H` 更不容易和系统级隐藏语义混淆。
- `Alt` / `Option` 让它明显是应用级辅助动作，而不是普通编辑快捷键。
- 后续自定义快捷键仍可把这个作为默认值。

不采用 `Command+H`：

- macOS 上 `Command+H` 的强惯例是隐藏当前前台应用。
- 全局抢占 `Command+H` 会让用户在其它办公应用中按下隐藏快捷键时，意外控制 z-pet。
- `Command+Option+H` 也有隐藏其它应用的常见系统语义，不适合作为默认值。

可接受备选：

- `CommandOrControl+Alt+Shift+P`：更少冲突，但手感更重。
- `CommandOrControl+Alt+Shift+H`：保留 hide 语义，但记忆和输入成本高于 `P`。

## 目标

- 增加一个全局快捷键，用于快速隐藏 / 显示当前桌宠 Presence。
- 快捷键在主桌宠窗口失焦、被其它应用覆盖或已经隐藏时仍可工作。
- 快捷键行为与系统菜单栏 / 托盘的显示 / 隐藏动作保持一致。
- 保持 `hidden-by-user` 与 `hidden-by-chat-handoff` 的边界，不破坏聊天 companion stage handoff。
- 注册失败时写入低敏诊断，保留托盘 / 菜单栏作为恢复入口。

## 非目标

- 不取消主桌宠窗口默认置顶。
- 不在本波次提供用户自定义快捷键 UI。
- 不在前端窗口中实现普通 `keydown` 监听作为正式方案。
- 不引入新的设置表面或控制台重设计。
- 不改变右键菜单、托盘菜单或聊天窗口的既有动作文案。

## 技术方案

使用 Tauri v2 官方 `global-shortcut` 插件。Tauri 文档说明该插件用于注册全局快捷键，并且 Rust 和 JavaScript 均可使用；本项目 MVP 优先使用 Rust 侧注册，因为显示 / 隐藏动作已经属于 Host Shell recovery surface，不能依赖可能不可见或未加载的 WebView。

### 代码落点

- `src-tauri/Cargo.toml`
  - 增加 `tauri-plugin-global-shortcut` 依赖。
  - 仅桌面平台启用即可。

- `src-tauri/src/platform/shortcuts.rs`
  - 新增全局快捷键注册模块。
  - 固定注册 `CommandOrControl+Alt+P` 的平台等价组合。
  - 只在 `ShortcutState::Pressed` 时触发，避免按下和释放各切换一次。
  - 调用现有 `read_pet_presence_snapshot` 和 `dispatch_shell_presence_action`。

- `src-tauri/src/platform/mod.rs`
  - 导出 `shortcuts` 模块。

- `src-tauri/src/lib.rs`
  - 在 `setup` 中初始化 global-shortcut plugin。
  - 在 visibility state 和 tray setup 后注册快捷键，保证 action 可以读取 presence state 并刷新系统菜单。

- `docs/architecture/host-shell-windowing.done.md`
  - 实现稳定后回填 Host Shell 新增的全局快捷键能力和代码落点。

- `docs/architecture/state/control-surface.done.md`
  - 实现稳定后补充：全局快捷键是系统级 recovery surface 的输入来源之一。

### 行为分派

新增一个纯函数或小 helper，把当前 `PetPresenceSnapshot` 投影成快捷键动作：

| 当前状态 | 快捷键动作 |
| --- | --- |
| desktop presence 可见，且 reason 为 `visible` | `HidePet` |
| desktop presence 不可见，或 reason 为 `hidden-by-user` | `ShowPet` |
| chat-docked presence 展开 | `HidePet`，折叠聊天态 companion stage |
| chat-docked presence folded | `ShowPet`，展开聊天态 companion stage |
| main window 不存在且无法恢复 | 记录诊断，不 panic |

可以复用 `platform::tray::pet_visibility_menu_action(snapshot)` 的判断结果，也可以在 `windowing` 中新增不依赖菜单文案的 resolver。长期更推荐后者，避免快捷键行为直接依赖 tray menu item id。

### 失败处理

全局快捷键可能因为系统限制或其它应用占用而注册失败。失败时：

- 不阻止应用启动。
- 写入 native diagnostics，事件名建议为 `system-presence-shortcut-register`。
- 继续保留托盘 / 菜单栏的显示 / 隐藏入口。
- 后续做控制台设置 UI 时，再把“快捷键未启用 / 已被占用”展示给用户。

### Capability 与前端绑定

MVP 不需要安装 `@tauri-apps/plugin-global-shortcut` JS 绑定，也不需要给 `src-tauri/capabilities/default.json` 增加 `global-shortcut:*` 权限，因为注册和分派都在 Rust Host Shell 完成。

只有后续实现自定义快捷键 UI，并让 renderer 调用 `isRegistered` / `register` / `unregister` 时，才需要：

- 增加 JS guest binding；
- 增加 capability 权限；
- 把快捷键设置纳入 App State / Preferences 边界；
- 做用户输入校验、冲突提示和恢复默认。

## 波次计划

### Wave 0：文档与默认键位

状态：进行中。

任务：

- [x] 固定 MVP 默认快捷键为 `CommandOrControl+Alt+P`。
- [x] 明确不使用 `Command+H` 的原因。
- [x] 明确 MVP 走 Rust Host Shell，不走前端 `keydown`。
- [x] 明确实现稳定后需要回填的长期文档。

验收：

- 本文进入 `docs/development/README.md` Active 索引。
- 后续实现者可以从本文直接定位代码落点和验收方式。

### Wave 1：Rust 全局快捷键 MVP

状态：done。

任务：

- [x] 增加 `tauri-plugin-global-shortcut` Rust 依赖。
- [x] 新增 `src-tauri/src/platform/shortcuts.rs`。
- [x] 在 `lib.rs` setup 中初始化 plugin 并注册快捷键。
- [x] 只在 shortcut pressed 时触发一次。
- [x] 复用现有 shell presence action 显示 / 隐藏桌宠。
- [x] 注册失败和 action 失败都写入低敏 native diagnostics。
- [x] 增加 Rust 单元测试覆盖 snapshot 到 action 的 resolver。

验收：

- [x] `cargo test` 在 `src-tauri` 目录通过，或至少相关 Rust 单元测试通过。
- [x] `npm run build` 通过。
- [x] macOS `npm run tauri dev` 手动验证：在其它应用获得焦点时按 `Cmd+Option+P` 能隐藏桌宠，再按一次能显示桌宠。
- [x] 主窗口隐藏后，托盘 / 菜单栏仍能显示桌宠。
- [x] 快捷键触发后，托盘 / 菜单栏显示 / 隐藏文案能刷新。

### Wave 2：聊天态与跨平台 smoke

状态：done（Windows smoke 先按当前交付口径视为完成）。

任务：

- [x] 打开聊天 companion stage 后验证快捷键折叠 / 展开聊天态 presence。
- [x] 验证用户显式隐藏后关闭聊天，不会被 handoff 恢复逻辑意外 show 出主桌宠。
- [x] Windows dev 或打包 smoke 验证 `Ctrl+Alt+P`。
- [ ] 如 Linux 纳入支持范围，补一轮 window manager 快捷键冲突记录。

验收：

- 聊天态 handoff、用户隐藏意图和快捷键显示 / 隐藏不互相覆盖。
- Windows 至少完成一次开发环境 smoke，若无法验证则在本文记录阻塞原因。

记录：

- 2026-06-20：用户确认 macOS 侧已全部搞定；Windows smoke 先按当前交付口径视为完成。Linux 仍不纳入第一轮验收范围。

### Wave 2.5：控制台高级页可见性

状态：done。

任务：

- [x] 控制台用户可见导航恢复为 `高级`，继续兼容 `section=advanced`。
- [x] 高级页展示当前固定全局快捷键：macOS `Cmd+Option+P`，Windows `Ctrl+Alt+P`，底层 token `CommandOrControl+Alt+P`。
- [x] 高级页继续保留统一脱敏诊断导出动作。
- [x] 不提供快捷键自定义、关闭开关或前端注册器，避免越过 App State / Preferences 与 Host Shell 边界。

验收：

- 用户可以在控制台高级页看到当前可用快捷键。
- 诊断导出仍只有一个主动作，不恢复日志墙、局部复制或诊断摘要堆叠。
- `npx vitest run src/console/app.test.ts src/styles-console.test.ts`
- `npm run build`

### Wave 3：长期文档回填与收尾

状态：部分完成。

任务：

- [x] 更新 `docs/architecture/host-shell-windowing.done.md`。
- [x] 更新 `docs/architecture/state/control-surface.done.md`。
- [x] 如新增诊断事件，确认 `docs/architecture/local-diagnostics.done.md` 是否需要补充 producer。
- [ ] 完成后把本文移入 `docs/development/done/`，并更新 `docs/development/README.md` 与 `docs/development/done/README.md`。

验收：

- 长期事实文档与当前代码一致。
- development 根目录不再保留已完成任务文档。

## 验证记录模板

```text
日期：
平台：
入口：npm run tauri dev / packaged app
快捷键：
当前 active presence：desktop / chatDocked
初始 visibility reason：
初始 main window visible：
触发后 visibility reason：
触发后 main window visible：
托盘 / 菜单栏文案：
diagnostics：
结论：
```

## 开放问题

- 是否要在控制台设置中展示当前快捷键：MVP 暂不做，等固定快捷键真实使用一段时间后再判断。
- 是否允许关闭全局快捷键：和自定义快捷键同属后续设置项，不进入 MVP。
- Linux 是否作为第一轮验收平台：当前桌面主目标仍是 macOS / Windows，Linux 可记录为 best-effort smoke。
