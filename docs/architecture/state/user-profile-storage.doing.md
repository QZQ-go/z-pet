# 用户 profile 存储

> 状态：doing
> 维护人：qzq
> 最后更新：2026-11-28
> Verified: 2026-11-28
> 更新触发：profile 分区、隔离规则、各 store 的物理路径或备份 / 恢复边界变化
> Code-Anchor: src-tauri/src/profile.rs#Profile
> Code-Anchor: src-tauri/src/profile.rs#resolve_aliases
> Code-Anchor: src-tauri/src/profile.rs#isolated_home_for
> Code-Anchor: src-tauri/src/profile.rs#suite_library_directory
> Code-Anchor: src-tauri/src/lib.rs#register_user_data_asset_scope
> Code-Anchor: src-tauri/src/commands/user_profile.rs#user_profile_paths
> Code-Anchor: src/ai/ai-settings-persistence.ts#resolveAiSettingsStorePath
> Code-Anchor: ops/profile-paths.mjs#resolveProfilePaths

## 职责

定义用户拥有的持久数据放在哪里、由谁写入，以及它们与应用程序包和可重建的 application support 如何分离。来源是 [ZP-2026-0181](../../tasks/doing/ZP-2026-0181-assistant-shared-workspace.md)：安装、更新、重装或卸载程序包不得覆盖或删除用户数据；`~/.zpet` 整体不是可被模型访问的工作区。

任务仍在推进。本文只把已经落地并经测试的部分写成当前事实，标注“实施中”的分区以后续切片为准；全部完成后再改为 `done`。

## 路径合同

用户 profile 根默认是用户目录下的 `.zpet`（`$HOME/.zpet`，Windows 为 `%USERPROFILE%\.zpet`），由 `src-tauri/src/profile.rs` 的 `Profile` 解析：

- `ZPET_PROFILE_HOME` 显式迁移整个 profile 根，凭据文件随之移动；`ZPET_CREDENTIALS_FILE` 可再单独覆盖凭据文件。两者都必须是绝对路径，空值等同未设置。
- 返回的路径都经 `resolve_aliases` 解析符号链接别名（已存在则规范化，尚不存在时规范化最近的已存在祖先），各 store 因此只有一种真实拼写，固定描述符读取、路径身份比较与 asset scope 匹配不会落空。
- 专属工作区目录名由 suite ID 的 SHA-256 前 12 位派生（`workspace-<id>`），只取决于本机 suite ID，改名不影响。

```text
~/.zpet/                              用户 profile：更新 / 重装 / 卸载应用不删除
  data/settings/ai-settings.json      AI 连接设置，不含凭据
  data/suite-library/                 preferences canonical 与导入 journal
  data/conversations/                 chat.sqlite 与附件
  data/assets/                        用户安装与创建的素材
  data/skills/                        导入的 Skill 与注册表
  credentials.json                    本机凭据
```

| 分区 | 内容 | 唯一写入者 |
| --- | --- | --- |
| `data/settings/ai-settings.json` | 连接、模型选择、首启向导记录；不含凭据值 | 前端 plugin-store，文件路径由 `user_profile_paths` 命令给出；原生只读（Hatch 执行器与生图路线的连接绑定校验） |
| `data/suite-library/` | `preferences.json` 版本化 envelope（套组库与应用偏好是同一个 revision / CAS 信封）、last-good、revision watermark、corrupt 留档、`legacy/`、`imports/` | native preferences repository（`preferences_*` 命令）；停机离线写方 `ops/import-zpet.mjs` |
| `data/conversations/` | `chat.sqlite`、`attachments/`、`pending-history-files/`、`history-backups/` | native `chat_database` 命令 |
| `data/assets/` | `installed-assets.json`、`imported/`、`uploads/`、`.staging/` | native `app_data_assets` 命令 |
| `data/skills/` | `registry.json`、`imported/` | native skills registry 命令 |
| `credentials.json` | provider 凭据 | 原生凭据命令；权限位在每次读写前收紧 |
| `data/assistant-private/` | 实施中：每宠 MEMORY、权限选择、操作审计与备份 | 切片 2b |
| `workspace`、`workspace-<id>` | 实施中：共享工作区与单宠专属工作区 | 切片 2b |
| `data/backups/` | 实施中：版本化 profile 导出与恢复记录 | 切片 7 |

应用偏好（主题、缩放、渲染偏好等）与套组库同在 `preferences.json`：整库 CAS 是备份导入、旧设置恢复和内联图片迁移的提交语义，首版不把它拆成两个文件。

## application support

Tauri 的 AppData / AppLocalData 只承载可重建的运行状态，不再是任何 canonical user data 的落点：`diagnostics/`（诊断库与聊天 trace）、`diagnostics/runtime/`（运行证据）、`management/`（外部管理通道）、`install-jobs/`（含外部投递 `drop/` 与提交证据 `evidence/`）、`hatch-tasks/`、`pet-window-state.json`、`app-update-*.json`，以及暂留在此处的 `assistant/`（切片 2b 迁入 profile）。

全仓库只有 `profile::app_support` 直接调用 Tauri 的 data root 解析；`tauri_data_roots_are_resolved_only_through_app_support` 扫描源码，任何新的直接调用都会让测试失败。`app_local_data_dir()` 同时是 Windows / Linux 的 WebView 数据目录，不改变它的解析结果。

## 隔离规则

- 日常 identifier `com.qzq.zpet`（安装版与非隔离的 `npm run tauri dev`）共用用户目录下的 `.zpet`。
- 其余 identifier（`dev:pet:agent*`、E2E 验收身份、QA 构建）由壳层在启动最前面登记隔离根：profile 根位于该 identifier 自己的 application support 下的 `profile/`，与 application support 同生命周期。这类实例无论用什么 HOME 启动，都不会把用户数据写进日常 profile。显式 `ZPET_PROFILE_HOME` 优先。
- 按 identifier 隐式隔离时只隔离用户数据：凭据文件留在用户目录下的 `.zpet`，QA 构建与 E2E 沿用真实凭据的既有行为不变；需要完全隔离时显式提供 `ZPET_CREDENTIALS_FILE`。`ops/launch-dev-pet.mjs --isolated` 显式导出这两个变量，并提供 `ZPET_DEV_ISOLATED_CREDENTIALS=1` 使用隔离 profile 自己的凭据文件。
- asset protocol 的静态 scope 为空。壳层启动时只按当前 profile 的解析结果登记 `data/assets/` 与 `data/conversations/attachments/`（`register_user_data_asset_scope`）；会话库、其 WAL、历史备份、套组库、设置、凭据与工作区都不可经 `asset://` 读取，隔离 profile 也无法触达日常 profile。setup 钩子在主线程同步执行并先于任何 IPC 分发，页面首个素材请求一定晚于登记。
- Node / ops 侧的同一合同在 `ops/profile-paths.mjs`（`npm run ops:profile-paths` 打印当前环境的解析结果）。

## 迁移策略

不做旧数据迁移。首版以新路径和干净测试数据为基线：旧位置（`Application Support/com.qzq.zpet/` 下的 `state/`、`chat/`、`pet-images/`、`skills/`、`ai-settings.json`）的既有数据原样保留，不删除也不覆盖，但新构建不再读取它们。发布前 clean profile 按新布局初始化；将来正式发布后的 schema 升级必须使用有 journal、可恢复、保留源数据的迁移。

## 验证入口

- `src-tauri/src/profile.rs`：分区互不嵌套、覆盖项校验、别名解析、identifier 隔离与凭据默认值、Tauri data root 静态扫描。
- `src-tauri/src/lib.rs`：启动只准备设置目录、asset scope 只登记两棵子树。
- `src-tauri/src/commands/user_profile.rs`：只暴露设置文件路径及其窗口范围。
- `src/ai/user-profile-paths.test.ts`：设置 store 在原生解析的路径打开，原生失败时不回退旧位置。
- `src/tauri-config.test.ts`：静态 asset scope 为空。
- `ops/profile-paths.test.mjs`、`ops/launch-dev-pet.test.mjs`、`ops/import-zpet.test.mjs`：Node 侧合同、隔离入口与离线导入器。

## 相关文档

- [Preferences / App State](./preferences-state.done.md)
- [Chat Persistence Boundary](../ai/chat-persistence-boundary.done.md)
- [AI Credential Boundary](../ai/ai-credential-boundary.done.md)
- [Pet Suite Package / Asset Store](../assets/pet-suite-package-and-asset-store.done.md)
- [Host Shell / Windowing](../host-shell-windowing.done.md)
