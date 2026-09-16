ID: ZP-2026-0035
Kind: feature
Title: AI 连接管理与会话选模分离
Created: 2026-09-16
Updated: 2026-09-16
Scope: ai, console, chat, persistence
Source: 用户确认取消互斥配置激活，按调查建议直接实施
Related: ZP-2026-0026, ZP-2026-0029, ZP-2026-0036

# AI 连接管理与会话选模分离

## 目标

设置页维护多条并存的连接；聊天可跨连接选择模型并按会话保存。保存、测试备用连接不切换聊天模型。新会话沿用最近选择，可配置固定默认。依据见 [调查报告](../../material/reports/ai-connection-activation-research-2026-09-16.md)。

## 验收

- [x] 去除连接「使用 / 使用中 / 停止使用」，连接行展示凭据、模型与测试摘要。
- [x] 多连接候选按连接分组并可搜索，同名模型不串账号。
- [x] 会话选择独立持久化，新会话默认与当前会话分离。
- [x] 测试结果关联所测模型和配置版本；失败不抢占选择，过期结果不覆盖新配置。
- [x] 未测试可聊天；无效 / 被删除引用提示重选，保留历史与草稿。
- [x] 旧配置迁移保留连接、凭据引用与选择；数据库只做增量字段扩展。
- [x] 自动检查与三档 WebView 浏览器验证通过，长期文档回填。

## 实施与风险

并行拆分 settings store、连接 UI、会话持久化；主任务负责聊天选模接线、集成与验证。实施开始时已有的无关修改按文件和 hunk 保留。

会话数据库 v6 增加 `selected_configuration_id` / `selected_model_id`，不读取或迁移凭据。旧会话字段为空时按既有选择初始化；显式选择失效后不自动换账号。数据库采用只添加可空列的增量 migration；旧版本数据升级与关闭重开已由 native 测试覆盖。发布前需按仓库治理要求在 PR 中明确迁移并由维护者确认。未进行生产发布或操作真实用户数据库。

保存连接不更改选择，编辑保留原 ID / credentialRef。连接测试只保存一个最近测试模型的结果与时间，并用递增 `testRevision` 拒绝配置编辑前发起的旧结果。聊天请求将当前会话配置快照传给 responder；文本、图片、工具能力与故事 responder 都使用该选择。自动命名保持独立。

## 验证记录

- 提交前全量 `npm test`：216 文件、2,172 项通过，包含新增的请求账号快照回归及长模型名称样式断言更新。
- `npm run build`：通过，包含 TypeScript、Pi 资源打包和 Vite 构建。
- native `cargo test chat_database`：16 项通过，包含 v5 → v6 迁移、选择更新、关闭重开与缺失引用保留。
- `npm run docs:check`、`npm run check:submodules`、`git diff --check`：通过。
- 设置 store / wiring 覆盖无 ID 的旧连接条目、旧 model 派生 active ID、明确未选择状态及无效旧 ID；会话测试覆盖各自选模、重载恢复、删除连接不替换、草稿保留和备用配置编辑不抢占。

### 浏览器记录（2026-09-16）

Ego 浏览器复用本地 Vite 服务，测试数据均为内存 fixture，没有真实 provider 请求。设置页使用 `http://localhost:1420/?view=console-smoke&scenario=ai-list`；聊天页使用 `http://localhost:1420/?view=chat` 并注入 production `mountPetChatApp`、内存设置 / 会话 store 与本地 responder。

| CSS viewport | DPR | 页面横向溢出 | 连接行 clientWidth / scrollWidth | 观察 |
| --- | --- | --- | --- | --- |
| 1100 × 760 | 1 | 0 px | 798 / 798 | 行内测试、编辑、模型管理可见；聊天菜单完整落在窗口内 |
| 820 × 620 | 1 | 0 px | 738 / 738 | 控制台导航折叠，连接摘要换行，聊天菜单内滚动 |
| 560 × 420 | 1 | 0 px | 518 / 518 | 连接列表纵向滚动；长名称省略、主操作保留；模型按钮正确省略且 title 提供全名 |

按连接搜索、ArrowDown / Enter 选择、Escape 返回触发按钮焦点均通过。17 个模型候选正确分组；同名模型切到备用连接后本地 responder 确认了实际请求选择。设置列表测试后显示所测模型 / 时间，高级设置可选择新会话默认模型。截图经本地检查后仅保存在临时目录，未加入 Git。默认截图接口超时后使用同一浏览器的 CDP `fromSurface:false` 与缩放捕获，CSS viewport 与 DPR 由 DOM 单独确认。

验证覆盖 WebView 前端与 native 数据库测试；未执行桌面安装包升级或真实网络推理，DComp 按仓库约定跳过。

## 收尾

2026-09-16：代码调整与验收完成；维护者确认效果无问题，并要求在当前分支提交推送。长期规则已回填 AI 聊天产品说明、AI 配置架构、聊天事件 / 持久化架构、控制台 UI 与聊天窗口 UI 文档。
