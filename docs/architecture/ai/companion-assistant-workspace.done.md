# 桌宠助理文件工作架构

> 状态：done（macOS 文件与笔记 v1；未声明 Windows 助理可用）
> 维护人：qzq
> 最后更新：2026-09-18

## 所有权与入口

[产品说明](../../product/桌宠助理产品说明.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md) 定义自动自有空间和两档工作权限。聊天仍是唯一日常任务入口；前端投影当前 suite 身份，native 拥有权限、文件 IO、持久任务与备份，Pi 只执行模型工具循环。

在 macOS 的兼容 Chat Completions 纯文本路线且 Node / 资源可用时自动启用。`ai_assistant_capability` 查询与请求选择共享路由和运行环境条件；缺项时聊天显示原因，普通聊天仍可用。Node 与分发契约见 [Pi 执行层](./pi-execution-layer.done.md)。图片输入和其他 API 协议仍使用普通聊天路线。

## 本机空间与身份

每只桌宠存储在 Tauri app data 下 `assistant/<SHA-256(suiteId)>/`：

- `workspace/`：用户托管材料和默认新成果，自动创建、跨会话保留。
- `backups/`：更新前原件，与操作记录关联。
- `state.json`：版本 1，权限模式与最近 100 个任务；记录目标、工具、结果、字节数、时间及备份路径，不存储读取正文。

新建、默认模板副本、复制及导入分配 `suite-<UUID>`，现有本机 ID 不迁移。重命名保留 ID；删除不删除私人 assistant 目录，并在删除确认中提供“打开保留空间”。后续新宠不会复用旧 ID。工作空间、权限和任务均不进入 preferences suite 或 `.zpet`；模型不能读取应用私有元数据、备份或其他桌宠空间。用户可通过明确的原生结果入口查看自己的备份。

## 权限与文件边界

`approval` 是默认模式，`full` 免应用的外部日常审批。模式只由聊天窗口的用户操作修改并持久化，模型工具没有修改权限的能力。自有空间直接读写；外部资源按本任务、规范化范围、文件系统对象身份和 read / create / update 操作授权。一次目录 read 覆盖列目录、搜索和连续读取；update 必须另有授权。拒绝记在本任务中，子路径、祖先范围或方法替换不能绕行。

授权对象与实际执行分离，等待之后和执行之前重新验证路径身份、取消与现行权限，资源被替换或权限降级会拒绝执行。请求明确只读时，原生识别常用只读表述并阻止外部写入；模型能力提示同时要求尊重完整用户指令。这不是任意自然语言约束的形式证明。

五个正式工具为 `list_directory`、`search_text`、`read_text_file`、`create_text_file`、`update_text_file`，仅 UTF-8 `.md` / `.markdown` / `.txt`。相对路径解析到当前空间；拒绝 `..`、符号链接、硬链接与非常规文件，遍历和读取均有预算。Unix 使用固定目录描述符与 no-follow 打开；Windows 文件层有 no-reparse 与对象身份检查，但助理执行器尚不在 Windows 启用。

单文件 24 KiB，每任务至多 24 次文件调用；遍历至多 1500 项，累计读取预算 4 MiB，序列化结果至多 48 KiB。创建不覆盖；更新必须携带最新读取 hash，写入前保存可恢复副本并记录开始事实，检查原件没有被并发修改。取消已完成的修改不会自动撤销。没有 shell、删除、移动、浏览器、Office 或后台调度工具。

## 任务与用户界面

每次原生请求生成新的 `chat-<UUID>`，重试不复用历史 task ID。任务 ID 遵守原生入口的 1–160 位 ASCII 字母、数字、`-`、`_`、`.` 白名单；带冒号的观测 trace ID 不能充当 task ID。任务状态为 running / waiting-approval / completed / failed / cancelled / interrupted。每只桌宠同一时间仅一个活动任务；任务结束清除临时授权。审批等待不消耗模型的活跃超时预算。

原生快照是权限、审批、目标与结果事实源。聊天标题行右侧通过“空间”入口打开 `pet-assistant-space` 单例非模态窗口；权限选择仍在 composer，审批展示真实范围与远端模型内容说明，工作详情默认折叠。空间文件与最近任务属于当前桌宠，可跨对话找回，不再插入消息时间线。Tauri 打开成果只接受当前空间中的文本或该桌宠记录中的实际产物 / 备份；控制台仅额外获得打开保留空间的入口。空间窗口通过专用 capability 取得自身基本窗口操作；聊天额外取得恢复最小化窗口能力。Rust `reader` 只允许空间窗读取快照和打开 / 定位验证过的结果，`owner` 继续把权限修改、审批、停止和资料选择限制在 `pet-chat`。空间窗关闭只清理自己的轮询，不取消聊天任务。窗口间仅同步显式选择的 suite ID 与名称，空间快照由新窗口直接读取原生事实源；切换 suite 丢弃旧请求结果。

原生每轮建立内部任务用于取消和授权边界，不等于需要展示工作卡。聊天仅把存在文件操作或已观察到授权请求的任务投影到工作卡和空间最近任务；普通文本轮次只展示消息。前端在授权解决期间保留工作身份，切宠清空观察记录，轮询按最新快照裁剪；原生持久记录和取消逻辑不受此展示过滤影响。

批准之后才发送工作 started / ended 事件，拒绝不伪造 working；UI 等待审批时暂停工作表现。停止、窗口关闭、切宠与宿主退出取消后续调用并回收 worker，已发生操作仍留记录。重启把未终结任务标为 interrupted，移除旧审批，不自动恢复任务。

## 代码与验收

- `src-tauri/src/commands/assistant/{mod.rs,files.rs}`：持久状态、审批、文件执行与结果入口。
- `src-tauri/src/commands/ai/streaming/{mod.rs,pi.rs}`：任务创建、审批桥、取消及工作事件。
- `ops/pi/file-tools.mjs`：公开参数契约与模型能力提示，不直接访问文件。
- `src/assistant/assistant-client.ts`、`src/chat/pet-chat-assistant-controller.ts`：类型桥、聊天权限 / 审批与工作状态投影。
- `src/assistant/assistant-space-app.ts`、`src/bootstrap/assistant-space-view.ts`、`src/shell/pet-assistant-space-window.ts`：独立文件浏览、身份同步和窗口生命周期。
- `src/state/pet-suite-local-id.ts`：本机新身份；suite 导入导出仍采用既有字段白名单。

真实临时目录测试覆盖权限、拒绝、竞态、取消、备份、重启及预算。`streaming/pi/assistant_integration.rs` 使用实际打包 SDK、loopback 模型协议服务器与原生 broker 验证五工具闭环、两次审批、拒绝和取消；不访问真实用户笔记或远端模型。验收记录见 [ZP-2026-0030](../../tasks/verifying/ZP-2026-0030-companion-assistant-v1.md)。

应用级授权不等同 OS 沙箱，完全开放具有实际外部修改权限。公开合并 / 发布前需要维护者审阅；回滚显式关闭 Pi 并保留 assistant 数据与备份，不删除用户成果。
