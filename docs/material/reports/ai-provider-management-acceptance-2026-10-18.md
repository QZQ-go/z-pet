# AI 服务商独立维护验收

日期：2026-10-18（Asia/Shanghai）。来源：当前代码、内存 fixture、单测与本机 Ego 浏览器。承接 ZP-2026-0127 后的使用反馈，不改变该任务已记录的历史结论。

## 发现与改动

此前已具备按配置 ID 编辑 / 删除的底层能力，但「管理服务」入口与更多菜单内的删除难以发现，模型编辑与服务编辑的对象不够明确。

- 主页面改为「管理服务商 · 数量」；模型来源可直接打开所属服务商编辑。服务列表显式显示编辑 / 删除，同名配置补账号序号。
- 服务编辑默认聚焦名称、凭据和地址，关联模型折叠；展开状态在模型操作重绘时保留，模型故障修复主动展开并聚焦选模。返回服务管理后焦点留在对应服务卡，直接来源编辑返回原来源按钮。
- 服务卡统计已添加成员，含停用项、排除候选；零模型不再从旧测试 modelId 补回。没有启用成员时禁用聊天 / 测试，编辑 / 删除仍可用。服务测试优先选仍启用的当前目标，否则使用首个启用成员。
- 删除确认展示受影响模型；存在其他同 provider 配置时只清理当前独立 Key，保留旧版共享 fallback。最后一个账号才清理共享 Key，重试不会扩大最初清理范围。默认 / 最近 / 标题引用清理继续由既有 store 承接。

实现入口：`src/console/ai-settings-model-overview.ts`、`ai-settings-configuration-card.ts`、`ai-settings-form-dialog.ts`、`ai-settings-panel.ts`、`src/styles/console-ai-settings.css`。当前事实已同步到 [配置架构](../../architecture/ai/ai-provider-configuration.done.md) 和 [控制台设计](../../design/control-console-ui-design.md)。

## 浏览器验证

入口 `http://127.0.0.1:1420/?view=console-smoke&scenario=ai-overview`，另使用 `ai-zero-service`、`ai-accounts` 与 `theme=dark`。均为生产 renderer + 隔离内存数据；未读取或修改用户真实账号。截图仅留本机，不提交。

| viewport / DPR | 服务窗口 clientWidth / scrollWidth | 编辑窗口 clientWidth / scrollWidth | 页面横向溢出 | 观察 |
| --- | --- | --- | --- | --- |
| 1100×760 / 1 | 798 / 798 | 718 / 718 | 0 | 服务行与操作可见，编辑字段和页脚完整 |
| 820×620 / 1 | 770 / 770 | 718 / 718 | 0 | 服务摘要换到第二行，操作仍可达 |
| 560×420 / 1 | 510 / 510 | 510 / 510 | 0 | 服务名保留宽度、操作放到摘要下；正文独立滚动，页脚按钮完整 |

三档浅色服务窗口与编辑窗口、三档深色服务窗口均完成度量和截图检查。验证来源快捷编辑改名后仍有原 5 个模型、只变更目标服务且焦点回来源；服务卡编辑 Escape 返回卡片；管理窗口 Escape 关闭并回到入口；零模型服务显示 0 / 暂无模型、聊天与测试 disabled，删除后保留正常空列表。模型与服务详细交互、同名账号与 Key 隔离由回归测试补齐。

## 工程验证与边界

最终 `npm test` 通过 344 个文件、4396 项测试，1 项既有跳过；`npm run build`（含 TypeScript、Pi bundle 与 Vite）通过，保留现有大 chunk 提示；`npm run docs:check` 和 `git diff --check` 通过。新增回归覆盖来源编辑的身份与成员保留、服务卡计数 / 账号区分、独立 Key 清理 / 重试、服务测试的启用目标及编辑窗口焦点。未执行正式发布、真实供应商调用或原生安装包验收；本次不改 native 权限、凭据格式或数据迁移。
