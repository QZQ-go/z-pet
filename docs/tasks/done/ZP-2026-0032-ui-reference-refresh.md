ID: ZP-2026-0032
Kind: maintenance
Title: UI 参考体系更新与旧 Playground 退役
Created: 2026-09-15
Updated: 2026-09-15
Scope: UI reference docs, playground, agent workflow
Related: docs/design/ui-reference-surfaces.md

# UI 参考体系更新

## 目标与决策

维护者认为 AI 设置、交互蓝图与快捷键的新风格符合偏好，授权调查 playground UI 资料并采用最优方案处理。结论：保留真实页面参考入口与共享控件状态检查，退役复制整页的静态样板和数字审美门禁。

调查基线 `2d2e0ed7`。旧 UI governance 硬编码过期颜色，包含已取消总览、旧 AI 卡片、Wave 信息与失效截图目录；旧 Lab Blueprint 被现行文档误称为可执行审美基线。无运行时调用的 design drafts 与数套 CSS 仍参与全局样式构建。交互蓝图 renderer 则已被真实控制台复用，必须保留。

## UI Brief

- 对象：供维护者和 Agent 使用的 UI 参考。
- 任务：选相近真实页面，检查实际共享控件状态。
- 参考：AI 设置的行组织、快捷键的轻分组。
- 主体：当前页面链接 → 组件状态 → 实时色卡，避免第二份页面实现。
- 操作：真实页面直达、本页按钮反馈、互斥切换、原生折叠与色值刷新。
- 滚动：playground stage 承接；standalone 不受侧栏挤压。
- 适配：标准与缩小桌面窗口，保持链接、输入与状态可达。
- 隔离：组件样本只改当前 DOM，真实页面链接不预填凭据或业务写操作。
- 验收入口：`http://localhost:1420/?view=playground&demo=ui-governance&frame=standalone`。

## 交付范围

- 将 AI 设置、交互蓝图、快捷键 / 高级明确为用户认可参考，记录观察区域、入口、源码位置与适用边界。
- 更新设计索引、North Star、Agent Contract、共享治理、工具 UI、Lab 历史说明、Agent 导航与 repo UI Skill。
- 旧 `ui-governance` URL 保留，内容改为 UI 参考与小型状态检查台；色块和色值读取当前 CSS。
- 删除 Lab Blueprint、旧样板孤立样式、Apple Quiet / Floating Glass 比较页及配套静态断言；保留交互蓝图与 runtime motion。
- 退役 CSS 数字审美阈值与 Wave 豁免，保留真实 shell / scroll / nav 合同及功能测试。
- 无业务配置、Tauri 权限或正式发布变更。历史样板可从 Git 恢复，无需在当前源码中继续归档副本。

## 验收

2026-09-15 完成：

- `npm test`：212 个文件、2,127 项测试通过。最后的 playground 导航 / 标题栏样式调整后，关联 3 个文件、19 项测试再次通过。
- `npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。
- repo UI Skill 的 `quick_validate.py` 通过。
- 独立 Agent 复核发现的文档固定门禁残留、已选分段按钮不可见焦点、孤立 Lab CSS 均已修正；新的焦点使用共享 `--pet-ui-focus-outline`。

浏览器使用 Ego Lite，以下均为 WebView 前端预览，DPR 1：

| 入口 | viewport | 页面 clientWidth / scrollWidth | 主滚动域 clientWidth / scrollWidth |
| --- | --- | --- | --- |
| UI 参考 standalone | 1100×760 / 820×620 / 560×420 | 1100/1100 · 820/820 · 560/560 | 1085/1085 · 805/805 · 545/545 |
| AI 设置 | 同上 | 1100/1100 · 820/820 · 560/560 | 880/880 · 600/600 · 560/560 |
| 快捷键 / 高级 | 同上 | 1100/1100 · 820/820 · 560/560 | 880/880 · 600/600 · 560/560 |
| 交互蓝图 | 同上 | 1100/1100 · 820/820 · 560/560 | 1100/1100 · 820/820 · 560/560 |

真实入口为 `?view=console&section=ai|advanced|blueprint`；UI 参考见上方验收 URL。普通 playground 在 1100×760 与 560×420 下也检查通过：顶部导航约 64px 高，stage 紧随其后，不重叠、不产生横向溢出。

观察与操作：

- 页面链接为可扫读行；缩小窗口后说明顺序换行，颜色与控件可在 stage 中滚动访问。滚动时 standalone 标题栏有不透明底色，避免内容与返回按钮重叠。
- 色块与 displayed computed value 一致，背景为当前 `#f6f6f3`；刷新正常。
- 按钮反馈、禁用、输入、互斥选择、原生 disclosure 正常；键盘 Tab 到已选项也显示 2px 青绿 outline。
- 从参考链接进入真实 AI 设置，打开添加连接后焦点落在服务商搜索；Escape 关闭并返回添加连接入口。未保存或提交业务数据。
- Playground 在 UI 参考与独立交互蓝图间切换正常，路由与内容同步。
- 三个真实页面的 1100×760 截图对照保持主要布局；各档 DOM 无页面级溢出、无可见缺图。蓝图的隐藏素材预览占位图没有 src，rect 为 0，不属于缺失资源。
- 截图仅保存于本机临时目录，未提交 Git。未做 Tauri 原生窗口或 DComp 实机验收；本次未改变相关宿主代码。

## 收尾

维护者授权的资料更新与清理已完成，任务结论已回填设计事实源。维护者已授权在当前任务分支 `codex/interaction-blueprint-polish-v3` 提交推送；交付提交以本文件的 Git 历史为准。清理仅针对已核对无消费者的静态样板，交互蓝图 renderer、runtime motion 与冻结 Lab fallback 保留；如需恢复旧样板从基线提交取回。

## 长期结论回填

[当前 UI 参考页面](../../design/ui-reference-surfaces.md)、[Agent 契约](../../design/ui-agent-contract.md)、[共享 UI 治理](../../design/ui-governance.md)。
