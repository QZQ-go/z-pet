# Lab Into Console MVP Roadmap

> 状态：active
> 维护人：qzq
> 创建日期：2026-06-10
> 目标：第一版把桌宠实验室从独立窗口迁入控制台，降低 MVP 窗口与 chrome 维护成本。

## 背景

当前 `?view=lab` 作为独立窗口承接 Hatch 生成桌宠流程，控制台 `?view=console` 承接套组、动作编辑、图库、AI 设置和高级诊断。对 MVP 来说，两套独立窗口会重复维护 titlebar、sidebar、窗口尺寸、入口路由和视觉 shell，也会让用户把“生成桌宠”和“继续编辑桌宠”理解成两个工具。

第一版迁移只解决窗口层合并：让实验室成为控制台里的一个 section。Lab 自己的人设图、槽位素材和配置三个内部页仍保留为 Lab 内部导航，不提升为控制台全局 section。

## 范围

- 控制台侧边栏增加两组：
  - `常规`：保留原有控制台 section。
  - `实验室`：新增 `生成桌宠` 入口。
- 控制台新增 `lab` section，用于挂载现有 Lab authoring workspace。
- 右键菜单或聊天态中“打开桌宠实验室”的行为改为打开 / 聚焦控制台并定位到 `section=lab`。
- `src/lab` 业务逻辑保留独立模块，只增加嵌入控制台 shell 的挂载模式。
- 独立 `?view=lab` 可暂时保留为开发 fallback，但产品入口不再优先创建独立 Lab 窗口。

## 非范围

- 不重命名整个控制台为 Studio / 工作台。
- 不重新设计所有控制台 IA。
- 不把 Lab 内部三页拆成三个控制台 section。
- 不重构 Hatch task runner、provider 凭据、`.zpet` review 或套组导入业务。
- 不把 Lab 扩展成完整动作编辑器或素材批处理后台。

## 实施步骤

1. 新增控制台 `lab` section 和侧边栏分组渲染。
2. 让 Lab 支持 `embedded` 挂载模式，嵌入时去掉独立窗口 titlebar 和外层 sidebar chrome。
3. 在控制台 `lab` section 中挂载 embedded Lab。
4. 将 `openPetLabWindow()` 改为复用控制台窗口 helper，路由到 `section=lab`。
5. 更新测试覆盖控制台导航、Lab 嵌入和窗口入口迁移。
6. 回填长期产品 / 设计 / 架构文档中关于控制台和 Lab 表面关系的描述。

## 验收

- 从桌宠右键菜单打开实验室时，只打开 / 聚焦控制台窗口，并进入实验室 section。
- 控制台侧边栏显示 `常规` 与 `实验室` 两组。
- 点击 `生成桌宠` 后，主内容区显示桌宠实验室，且人设图 / 槽位素材 / 配置三个内部页切换仍可用。
- 原有 Lab 生成任务创建、刷新、继续生成、取消、重试、清理、安装前审阅和 provider 凭据配置测试继续通过。
- `npm test` 与 `npm run build` 通过。
