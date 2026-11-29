# AI 设置层级精简调查：OpenBitFun 1.0.12 与六个开源项目

核对日期：2026-11-27（UTC+8）。来源类型：client-derived，上游固定提交的源码阅读与本机安装包交叉验证，加上 z-pet 静态代码阅读；未运行任何应用。触发问题：维护者在「管理服务商」窗口看到每个服务商行同时有「测试」「检查认证」和多行状态，认为 AI 设置层级多且乱。本文只记录调查证据与建议，不构成产品决定；现行采用决定见 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md#ai-设置的专项采用决定2026-10-18)，下文建议均未实施。

## 结论先行

- z-pet 的层级深度与 OpenBitFun 基本相同，都是主页 → 二级窗口 → 表单；换 Key、删除服务商、确认可用的点击数相当。差别在服务商行的密度：OpenBitFun 每个服务商 2 个动作、0 行状态，z-pet 是 5 个按钮加 1 个菜单、最多 4 行状态。
- 六个参考项目没有一个在服务商层同时提供「测试连接」和「检查认证」。「检查认证」是 z-pet 独有的动作。
- 「测试」在这些项目里要么不存在（OpenCode、DeepSeek Harness、Codex），要么只挂在模型上（OpenBitFun、ZCode、Cherry Studio）。没有项目在服务商行上放测试按钮。
- 服务商行的状态最多一个：凭据是否存在（DeepSeek Harness）、就绪三态圆点（ZCode）、来源徽标（OpenCode），或者不显示（OpenBitFun）。
- 测试结果在 OpenBitFun、ZCode、Cherry Studio 都只留在内存，配置一变即清空。z-pet 把它持久化到设置文件，这是「已验证」与「认证状态不可用」能同屏的前提之一。
- 乱感来自历史层叠，不是某一次设计。ZP-2026-0127 采用模型池时，「管理服务商」复用了更早的连接卡片，没有按「次级维护」的定位瘦身；「检查认证」随后由一个没有任务号的提交加入；2026-11-27 模型行拍平时服务商卡没有同步处理。
- 建议把「管理服务商」收敛到 OpenBitFun「管理连接」的形态，行上只留「编辑」和「删除服务商」。需要维护者裁决的 6 个点见第 7 节。

## 1. 来源和方法

| 对象 | 固定版本 | 取证方式 |
| --- | --- | --- |
| z-pet | `dev` @ `eabbd659`（2026-11-27） | 静态阅读与只读 `git log`；未运行应用、构建或测试 |
| OpenBitFun | 发布提交 [`447d8feda3d3`](https://github.com/openBitFun/OpenBitFun/commit/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422)（v1.0.12，2026-11-20） | 仓库已从 GCWing 迁到 openBitFun 组织。只读稀疏检出设置场景目录（`app/scenes/settings`）与 `locales/*/settings`，与本机安装包 `dist/version.json` 的 `gitCommitFull` 一致；安装包压缩产物只作交叉验证 |
| ZCode 开源版 | [`zai-org/ZCode`](https://github.com/zai-org/ZCode) tag `v4.0.0` = [`a4b4445`](https://github.com/zai-org/ZCode/commit/a4b4445)（2026-11-23），Apache-2.0 | 源码阅读；本机桌面版 4.0.0 的内置 provider 目录与该 tag 文件 SHA-256 相同 |
| OpenCode | [`anomalyco/opencode`](https://github.com/anomalyco/opencode) `dev` @ [`2b8f912`](https://github.com/anomalyco/opencode/commit/2b8f912c8623a79688e236aa94d1e384fac3a325)，另核对 `opencode-rune` @ `2cf33e9` | Desktop（`packages/desktop` + `packages/app`）开源，当前为 V2 形态 |
| DeepSeek Harness | [`deepseek-ai/deepseek-harness`](https://github.com/deepseek-ai/deepseek-harness) `master` @ [`4b399c3`](https://github.com/deepseek-ai/deepseek-harness/commit/4b399c39a6d1479cd84ca591b4d7c88e24d38a96)（0.2.3-alpha.2，2026-11-22） | 源码与文档阅读 |
| Cherry Studio | [`CherryHQ/cherry-studio`](https://github.com/CherryHQ/cherry-studio) `main` @ [`dd7245b`](https://github.com/CherryHQ/cherry-studio/commit/dd7245b048d5763abb68fec2e2e431d02948fbb1)，对照 v1.9.13 @ `da22fb79` | 源码阅读 |
| Codex CLI | [`openai/codex`](https://github.com/openai/codex) `main` @ [`afe555b`](https://github.com/openai/codex/commit/afe555b9d3e95b4f58b247212565070f1555bc5d) | 源码与文档阅读；桌面 App 界面不开源，未取证 |

补充说明：

- OpenCode、DeepSeek Harness、ZCode 的三条关键论断由主代理独立复核：OpenCode 保存 Key 的处理函数只做表单校验后落库（core 包 `integration.ts` 第 717–735 行）；DeepSeek Harness 文档原文「Detection does not validate the credential or test the connection.」；ZCode 测试按钮只在模型行组件里，左栏条目只有选中与排序。OpenBitFun 的页面结构由主代理直接阅读源码核对。
- 未读取本机任何应用的用户数据与凭据；OpenBitFun 的 `config/app.json` 只输出过键名与类型。
- Cherry Studio、Open WebUI 一类通用 Chat 项目只用于 provider 设置信息架构的局部参考，不作为整体架构结论，边界见 ADR 0006。

## 2. z-pet 现状

### 2.1 层级树

```text
AI 设置主页
├─ 页头「添加模型」
├─ 模型服务：服务商 chip（点击 → 编辑服务商表单）｜ⓘ 凭据存储说明｜「管理服务商 · N」
├─ 模型池：搜索 /「供应商」筛选；模型行 = 名称 · 来源 · 测试状态｜思考强度 · 编辑 · 测试 · 删除 · 启用
└─ 默认模型：新会话默认模型 · 自动命名 · 图像理解
管理服务商（二级窗口）
└─ 服务商卡 = 标识 · 名称 · 凭据短状态
     ｜N 个模型 +「管理模型」｜模型摘要｜测试状态行｜认证状态行｜修复提示行
     ｜主动作（开始聊天 / 填写 API Key / 修复连接 / 修复地址）· 测试 · 检查认证
     ｜编辑服务商 · 删除服务商 · ⋯（查看概览；修复态多一项开始聊天）
     ├─ ⋯ →「AI 连接概览」对话框（只读 10 行）
     ├─「删除服务商」确认对话框
     ├─「编辑服务商」→ 连续表单
     └─「管理模型」→「添加模型」窗口（不显示已有模型）
连续表单（添加模型 / 编辑服务商 / 添加模型 / 编辑模型四种模式共用一套模板）
└─ 基本区｜模型区（逐行「高级模型设置」折叠；「快速添加」折叠内再套「刷新诊断」折叠；「手动添加」折叠）
   ｜「高级兼容设置」折叠｜草稿提示对话框
```

代码入口：主页的模型服务分区在 `src/console/ai-settings.ts` 第 255–292 行，模型池在 `src/console/ai-settings-model-overview.ts` 第 176–210 行；「管理服务商」窗口在 `src/console/ai-settings.ts` 第 381–390 行；服务商卡在 `src/console/ai-settings-configuration-card.ts` 第 180–285 行；连续表单在 `src/console/ai-settings-form-dialog.ts` 第 895–1056 行。

### 2.2 服务商卡的动作与状态

位置均指 `src/console/ai-settings-configuration-card.ts`。

| 类别 | 内容 | 位置 |
| --- | --- | --- |
| 主动作 | 开始聊天；缺 Key 时换成填写 API Key；智谱地址错配时换成修复地址；最近测试失败时换成修复连接 | 第 64–111、228–230 行 |
| 行内按钮 | 测试、检查认证、编辑服务商、删除服务商 | 第 256–259 行 |
| 更多菜单 | 查看概览；修复态下多一项开始聊天 | 第 277–278 行 |
| 链接 | 管理模型（打开标题为「添加模型」的窗口，该模式只列本次新选的模型） | 第 248 行；`src/console/ai-settings-form-dialog.ts` 第 408 行 |
| 状态行 | 凭据短状态（密钥已保存 / 待填写密钥 / 密钥可选 / 无需密钥）；测试状态（已验证 / 未验证 / 最近测试失败）；认证状态（认证已配置 / 认证缺失 / 认证状态不可用 / 未检查认证）；修复提示 | 第 219–225、243、250–252 行 |

### 2.3 两个验证动作的语义

| 项 | 测试 | 检查认证 |
| --- | --- | --- |
| 做什么 | 对「测试模型」发一次最小生成请求：固定一句话，输出上限 16 token | 调 `ai_get_auth_status`，由 worker 判定认证配置是否齐全 |
| 用哪个模型 | 连接的 `modelId`，停用时取第一个启用成员；只测这一个 | 不发模型请求 |
| 费用 | 真实请求，可能消耗额度并计入限流 | 无 |
| 结果去向 | 写入 `modelTests` 与 `connectionTest`，持久化到 `ai-settings.json` | 只写入控制台内存的 `aiAuthStatuses` |
| 失效 | 请求配置变化时旧记录失效 | 没有任何失效路径；换 Key、删连接后不会刷新 |
| 初始显示 | 未验证 | 未检查认证 |

「认证状态不可用」的含义是「无法判定」，来源包括路由不成立、凭据读取失败、worker 超时或失败、非 Tauri 环境，不是「Key 有问题」；但它和「认证缺失」同为危险色（`src/styles/console-ai-settings.css` 第 830–832 行）。截图里「密钥已保存」「已验证」「认证状态不可用」同时出现，三者来自三个互不联动的数据源。若截图取自浏览器参考页，结果是确定的：fixture 没有注入 `aiAuthStatusRunner`，默认 runner 抛错后被记为 `unavailable`（`src/bootstrap/console-smoke-fixtures.ts` 第 543–551 行）。

### 2.4 引入来源

| 层级或动作 | 引入 | 动机 |
| --- | --- | --- |
| 更多菜单、概览对话框 | ZP-2026-0029 | 低频操作进菜单 |
| 卡片状态驱动主动作与修复提示 | ZP-2026-0091 | 让设置页回答「能否聊、下一步做什么」 |
| 「开始聊天」携带连接意图 | ZP-2026-0114 | 显式连接聊天入口 |
| 模型池、连续表单、「管理服务」定为次级窗口 | ZP-2026-0127（`66bd6bb0`） | 采用 OpenBitFun 流程 |
| 「管理服务商」独立窗口、行内编辑与删除 | `d31cf079`（2026-10-18） | 服务商与模型池分离 |
| 「检查认证」与认证状态行 | `c4923504`（2026-10-19，无任务号，归在 ZP-2026-0129 的后续提交） | 接入 Pi 认证状态；设计文档的连接行规范从未收录 |
| 模型行拍平，去掉聊天入口与三点菜单 | `eabbd659`（2026-11-27） | composer 已能按连接切换模型 |

ZP-2026-0127 第 3.1 节对「管理服务」的定位是：次级文字操作，可查看零模型服务、轮换 Key、删除整个服务。当前服务商卡上的其余动作都早于或外于这个定位。

### 2.5 其他事实

- 进入同一个连续表单的入口有 10 个，落在 4 种模式；同一配置的编辑表单有 4 个入口（chip、模型行来源链接、卡片编辑、修复动作）。
- 同一状态在卡片与模型池用词不同：卡片是「未验证 / 最近测试失败」，模型池是「未测试 / 测试失败」。
- 用户可见名词混用。9 个界面源文件里的出现次数：连接 50、服务商 37、配置 30、凭据 25、API Key 22、密钥 19、账号 13、供应商 2。删除流程一处就用了三套词：标题「删除服务商」、正文「移除…的连接配置」、toast「AI 连接已删除」。
- 概览 10 行里，「连接名称」「服务商」「凭据状态」「测试模型」「模型数量」「最近测试」在卡片上已有；「基础表情反馈」是写死的常量（`src/console/ai-settings-render-utils.ts` 第 51–53 行）。
- 文档已与代码不一致：`docs/architecture/ai/ai-provider-configuration.done.md` 第 93、170 行与 `docs/product/AI桌宠聊天产品说明.md` 第 86、129 行仍写模型行有聊天入口和更多菜单；`docs/design/control-console-ui-design.md` 第 211、344 行的连接行清单没有「检查认证」。
- 死代码：`src/console/ai-settings-model-selector.ts`（276 行）全仓无引用；`src/console/ai-settings-diagnostics.ts` 的三个渲染函数（第 153、219、271 行）只被导入、没有调用；`ConsoleAiSettingsPage` 的 `advanced` 值无入口；首启向导的监听器没有对应节点。

## 3. OpenBitFun 1.0.12

### 3.1 页面结构

页面在导航里叫「模型」，位于「模型与智能体」分组首位，是单个页面，没有 Tab、子路由或 URL。下文 `MSP` 指 [`ModelSettingsPage.tsx`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx)。

```text
模型（列表页）
├─ 模型来源
│  ├─ API 模型 ………… [添加模型]  服务商胶囊 = [名称（点击 → 编辑服务商）] [× 删除服务商]
│  ├─ Magpie ……………… 行内展开面板
│  ├─ 订阅服务 ………… [添加订阅]  胶囊（同上）
│  └─ 图像生成模型 … [添加模型]
├─ 智能模式 …………… [配置智能模式]
├─ 全部模型
│  ├─ 区头图标：同步标签 / models.dev 目录 / 管理连接
│  ├─ 默认模型槽位（立即保存）
│  ├─ 搜索 / 能力 / 供应商
│  └─ 模型卡 = 名称 · 测试状态点 · 标签 · 服务商名｜（悬停显示）测试连接 · 编辑 · 更多 › 删除 · 启用
├─ 模型池（故障转移池）
└─ 更多设置（默认折叠）：响应超时 / 网络代理

管理连接（Dialog，MSP:5326-5441）
├─ 标题栏：管理连接  [＋ 添加服务商]
└─ 模型服务 › 服务商分组（默认折叠）
     组头 = ▸ 名称  模型数  请求格式标签 ｜[编辑] [删除服务商]
     展开后 = 模型行｜启用 · 测试连接 · 编辑 · 删除 › 行详情
```

### 3.2 服务商层只有两个动作

服务商在页面上出现在两处，都没有测试、认证检查、聊天或状态行：

| 位置 | 显示 | 动作 | 源码 |
| --- | --- | --- | --- |
| 模型来源 · 胶囊 | 服务商名 | 点名称进编辑器；右侧删除图标 | [MSP 4967-4996](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4967-L4996) |
| 管理连接 · 分组头 | 箭头、名称、模型数、请求格式 | 编辑；删除服务商 | [MSP 5409-5427](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L5409-L5427) |
| 编辑器页脚 | — | 删除服务商、取消、保存 | MSP 5699-5733 |

「管理连接」的入口只有一处：「全部模型」区头的插头图标，且至少有一个模型才出现（MSP 5097-5107）。服务商编辑器里没有测试按钮，必须先保存才能测。

### 3.3 测试连接

- 只出现在模型上：模型卡（[`ModelPoolCardActions.tsx`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/app/scenes/settings/pages/ai/ModelPoolCardActions.tsx) 52-62）与管理连接里的模型行（MSP 4722-4733）。
- 是真实的模型生成请求；多模态模型成功后追加一次图片输入请求（[`commands.rs`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/apps/desktop/src/api/commands.rs#L1172-L1271)）。
- 结果按模型记在组件内存里，不写入配置；配置或设备变化即清空（MSP 699-719）。展示为标题旁的状态点，悬停看完整信息。
- 保存成功后自动测一次（MSP 2326-2358）。新服务商只测第一个模型；已有服务商只在连接信息变化时测一个代表模型；只改上下文窗口、思考预设、标签不测（[`modelConnectionTestPlan.ts`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/infrastructure/config/components/modelConnectionTestPlan.ts) 79-117）。
- 没有任何「只检查密钥、不发模型请求」的独立动作。最接近的是「快捷添加」里拉取模型列表，失败只提示并回退预设，不落状态。

### 3.4 相对 v1.0.6

「管理连接」Dialog 的列表和行内动作没有变化，仍是分组头「编辑 + 删除服务商」加可展开的模型行。页面其余部分有扩充：分区改名为「模型来源」「全部模型」，新增 Magpie、图像生成、故障转移模型池、备用渠道、智能路由、订阅额度与账号池。ADR 0006 固定的 v1.0.6 基线在这一点上仍然成立。

## 4. 其他项目

| 项目 | 服务商条目上的动作 | 服务商层状态 | 测试 / 验证 | 依据 |
| --- | --- | --- | --- | --- |
| ZCode v4.0.0 | 左栏条目 0 个按钮（点击选中、拖拽排序）；详情头部 1 个启用开关加 ⋯（重命名、删除） | 三态圆点：就绪 / 未就绪 / 未启用 | 「测试模型」在模型行，发一次真实请求；保存靠自动保存，只做本地结构校验 | [`Navigation.tsx`](https://github.com/zai-org/ZCode/blob/v4.0.0/packages/ui/src/settings/model-provider-section/Navigation.tsx)、[`ProviderFormControls.tsx`](https://github.com/zai-org/ZCode/blob/v4.0.0/packages/ui/src/settings/model-provider-section/ProviderFormControls.tsx) |
| OpenCode Desktop | 已连接行：账户菜单加 ⋯（Rename、Remove）或 Disconnect；未连接行：+ Connect | 来源徽标（API key / Account / Environment / Config）；运行时的 Needs sign-in | 没有测试按钮。保存 Key 只校验表单后落库；失效只用运行时 `needs_auth` 表达，不落盘 | [`providers.tsx`](https://github.com/anomalyco/opencode/blob/2b8f912c8623a79688e236aa94d1e384fac3a325/packages/app/src/settings/providers/providers.tsx)、[`integration.ts`](https://github.com/anomalyco/opencode/blob/2b8f912c8623a79688e236aa94d1e384fac3a325/packages/core/src/integration.ts) |
| DeepSeek Harness | 行上：编辑、删除 | 凭据存在性圆点：API 密钥已配置 / 缺失 | 没有测试或验证动作，保存只做本地校验。文档写明「Detection does not validate the credential or test the connection.」 | [`providers.md`](https://github.com/deepseek-ai/deepseek-harness/blob/4b399c39a6d1479cd84ca591b4d7c88e24d38a96/docs/user/guide/providers.md)、[`ModelsSection.tsx`](https://github.com/deepseek-ai/deepseek-harness/blob/4b399c39a6d1479cd84ca591b4d7c88e24d38a96/packages/client/ui-settings-models/src/client/ModelsSection.tsx) |
| Cherry Studio v2 | 列表项右键或 ⋯：编辑、添加实例、模型备注、删除；详情头部启用开关 | 只持久化「启用」开关 | 「检测」在详情页，选模型后发真实请求，通过即自动启用；结果存内存缓存，配置一变即清空 | [`ProviderListItemWithContextMenu.tsx`](https://github.com/CherryHQ/cherry-studio/blob/dd7245b048d5763abb68fec2e2e431d02948fbb1/src/renderer/pages/settings/ProviderSettings/ProviderList/ProviderListItemWithContextMenu.tsx)、[`ProviderModelCheck.tsx`](https://github.com/CherryHQ/cherry-studio/blob/dd7245b048d5763abb68fec2e2e431d02948fbb1/src/renderer/pages/settings/ProviderSettings/ModelList/ProviderModelCheck.tsx) |
| Codex CLI | 列表设默认；详情只读，可编辑配置 | `configured`，不称 `valid` | 无。保存 API Key 时提示「Authentication is checked when you send a request.」 | [`login.rs`](https://github.com/openai/codex/blob/afe555b9d3e95b4f58b247212565070f1555bc5d/codex-rs/cli/src/login.rs) |
| **z-pet 现状** | 主动作（4 选 1）、测试、检查认证、编辑服务商、删除服务商、⋯（查看概览）、管理模型链接 | 凭据短状态、测试状态、认证状态、修复提示 | 服务商卡「测试」（测 1 个模型）与模型池行「测试」并存；另有「检查认证」；测试结果持久化 | 第 2 节 |

补充观察：

- ZCode 与 Cherry Studio 采用左列表加右详情的主从布局，服务商列表本身就是设置页主体，没有单独的「管理」窗口。这会改动 z-pet 主页的分组卡片结构，不在本次建议范围内。
- DeepSeek Harness 的决策笔记写明不缓存可用性布尔值，理由是它可能与实际执行不一致；OpenCode 把失效做成单一运行时状态，出口是回到同一个连接流程。
- 这些项目各有唯一的服务商名词：OpenBitFun 与 DeepSeek Harness 用「服务商 / 提供商」，ZCode 用「供应商」，OpenCode 用 Provider。

## 5. 横向对比

| 维度 | OpenBitFun | ZCode | OpenCode | DeepSeek Harness | Cherry Studio | Codex | z-pet |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 服务商行动作数 | 2 | 0（详情 2） | 1–2 | 2 | 0（菜单 4） | 1 | 5 按钮 + 菜单 2 项 |
| 服务商行状态行数 | 0 | 1 个圆点 | 1 个徽标 | 1 个圆点 | 1 个开关 | 0 | 最多 4 |
| 服务商层测试按钮 | 无 | 无 | 无 | 无 | 无（详情页有） | 无 | 有 |
| 独立「检查认证」 | 无 | 无 | 无 | 无 | 无 | 无 | **有** |
| 模型层测试按钮 | 有 | 有 | 无 | 无 | 有 | 无 | 有 |
| 保存时验证 | 保存后自动测 | 否 | 否 | 否 | 向导内可选 | 否 | 保存后自动验证 |
| 测试结果持久化 | 否 | 否 | 无此概念 | 无此概念 | 否 | 无此概念 | **是** |
| 设置内聊天入口 | 无 | 无 | 无 | 无 | 无 | 无 | **有** |

点击层数（不含输入）：

| 任务 | z-pet | OpenBitFun |
| --- | --- | --- |
| 给已有服务商换 Key | 2（chip → 表单 → 保存） | 2（胶囊 → 改 → 保存） |
| 删除服务商 | 3（管理服务商 → 删除 → 确认） | 2（胶囊 × → 确认）；经管理连接也是 3 |
| 确认某模型可用 | 1（模型池行测试） | 1（卡片测试） |
| 新增服务商后，在设置内用该连接开始聊天 | 5（添加模型 → 选服务 → 提交 → 管理服务商 → 开始聊天）；已有连接为 2 | 不提供 |

## 6. 差异归因

1. **采用时换了主体，没换配件。** ZP-2026-0127 把主页改成模型池，并写下「管理服务」是次级维护窗口；但窗口里的服务商卡沿用 ZP-2026-0029、0091、0114 累积的连接卡片，动作一个没减。
2. **「检查认证」游离在规范之外。** 它没有任务号，设计文档的连接行清单没有收录；其输出 `configured / missing` 与摘要行的「密钥已保存 / 待填写密钥」表达同一事实，多出的 `unavailable` 又被涂成危险色。
3. **同一事实三处表达。** 凭据是否存在出现在摘要行、主动作和认证状态行；测试结果出现在服务商卡（只看一个模型）和模型池行（逐模型），两处用词还不一致。
4. **模型行已拍平，服务商卡未跟进。** `eabbd659` 以「composer 已能按连接切换模型」为由去掉了模型行的聊天入口；服务商卡上的「开始聊天」成为设置内仅存的聊天入口，且同时出现在主动作位和 ⋯ 菜单。

## 7. 精简建议（提案，未实施）

### 7.1 目标形态

```text
管理服务商（二级窗口）
├─ 标题栏：管理服务商  [＋ 添加模型]
└─ 服务商行 = 名称 · 模型数 ·（仅缺必填 Key 时）待填写 API Key｜[编辑] [删除服务商]
     └─ 删除确认（对话框）
```

服务商卡从 5 个按钮加 1 个菜单、最多 4 行状态，收敛到 2 个动作、0 到 1 行状态。主页三个分区与连续表单的结构不变。

### 7.2 逐项建议

| # | 现状 | 建议 | 依据 |
| --- | --- | --- | --- |
| 1 | 主动作、测试、检查认证、编辑、删除、⋯、管理模型链接 | 只留「编辑」和「删除服务商」 | OpenBitFun 分组头；ZP-2026-0127 第 3.1 节定位 |
| 2 | 「检查认证」按钮与认证状态行 | 下线 | 六个参考项目均无；凭据存在性已由摘要行自动表达；`aiAuthStatuses` 仅内存且无失效路径 |
| 3 | 服务商卡「测试」 | 下线，测试只留在模型池行 | OpenBitFun 与 ZCode 都把测试放在模型上；卡片只测 `modelId` 一个模型，状态行也只反映它 |
| 4 | 凭据、测试、认证三行状态加修复提示 | 至多一行：缺必填 Key 时显示「待填写 API Key」 | ZCode 三态圆点；DeepSeek Harness 凭据存在性；OpenBitFun 无状态 |
| 5 | 状态驱动主动作（开始聊天 / 填写 API Key / 修复连接 / 修复地址） | 撤出服务商行：缺 Key 由红点与编辑表单聚焦承接，地址错配由表单内联错误承接，最近失败由模型池行的失败状态承接 | OpenCode 只保留一个回到连接流程的出口；参考项目的服务商行没有聊天入口 |
| 6 | 「查看概览」对话框 | 下线，技术信息归诊断导出 | 10 行里 6 行卡片已有，1 行是常量；参考项目无对应物 |
| 7 | 「管理模型」链接 | 下线，或改为关闭窗口并在模型池按该服务商筛选 | 现在打开的是不显示已有模型的添加窗口，无法停用或删除 |
| 8 | 窗口没有新增入口 | 标题栏加「添加模型」 | OpenBitFun 管理连接的标题栏有「＋」（MSP 5336-5345） |
| 9 | 连接 / 服务商 / 供应商 / 账号 / 配置混用；密钥 / API Key / API 密钥混用 | 统一为「服务商」「模型」「API Key」 | 每个参考项目只有一个服务商名词 |
| 10 | 卡片「未验证 / 最近测试失败」，模型池「未测试 / 测试失败」 | 统一用模型池的用词 | — |
| 11 | 死代码与过期文档 | 随实现一并清理并同步 | 第 2.5 节 |

第 5 条不改变「测试只说明一次结果」的契约（ZP-2026-0089），只改变它的呈现位置。

### 7.3 需要维护者裁决

1. 是否撤掉设置内最后一个「开始聊天」入口（ZP-2026-0114）。
2. 是否撤掉 ZP-2026-0091 的状态驱动主动作，还是保留一个。
3. 是否下线「查看概览」（ZP-2026-0029）。
4. 「检查认证」的后端链路如何处理。建议先只摘掉界面：`auth-status-worker.mjs` 是随包 Pi 运行时的四个 worker 之一，彻底退役要同时改 `ops/pi/build-runtime.mjs`、`ops/ai-release-runtime.mjs` 和两个 WebView E2E 回执的产物清单，适合另行决定。
5. 术语选型：「服务商」加「API Key」，还是保留「API 密钥」。
6. 管理窗口是否像 OpenBitFun 一样支持展开模型行；z-pet 已有模型池，建议不展开。

### 7.4 最小改动版

不改产品定位、只消除重复时，可以先做第 2、3、10 条，并去掉 ⋯ 菜单里重复的「开始聊天」。服务商卡降到 3 个按钮加 1 个菜单、1 到 2 行状态。

## 8. 影响面

实现时需要同步修改：

- 渲染与交互：`src/console/ai-settings-configuration-card.ts`、`ai-settings-panel.ts`、`ai-settings.ts`、`ai-settings-state.ts`、`ai-settings-render-utils.ts`、`src/styles/console-ai-settings.css`。
- 认证状态链路（若彻底退役）：`src/ai/ai-auth-status.ts`、`src/ai/ai-tauri-auth-status-runner.ts`、`src-tauri/src/commands/ai.rs`、`src-tauri/src/commands/ai/pi_transport.rs`、`ops/pi/auth-status-worker.mjs`，以及随包运行时清单 `ops/pi/build-runtime.mjs`、`ops/ai-release-runtime.mjs`。
- 测试：`src/console/ai-settings-panel.test.ts`（五态卡片、检查认证、开始聊天与修复、风险披露、菜单键盘）、`ai-settings-configuration-card.test.ts`、`ai-settings-provider-delete.test.ts`、`ai-settings-model-actions.test.ts`、`src/styles-shared-ui.test.ts`、`src/ai/ai-tauri-auth-status-runner.test.ts`、`ops/pi/auth-status.test.mjs`，以及 `src/bootstrap/e2e-ai-*.ts` 场景视图与 `ops/run-ai-release-e2e.mjs`。
- 文档：`docs/design/control-console-ui-design.md`、`docs/design/ui-reference-surfaces.md`、`docs/architecture/ai/ai-provider-configuration.done.md`、`docs/product/AI桌宠聊天产品说明.md`、`docs/design/ui-governance.md`，并新建任务文档。

## 9. 未验证与局限

- 没有运行 OpenBitFun、ZCode、OpenCode、DeepSeek Harness、Cherry Studio 的设置界面，层级与显隐条件来自源码；OpenBitFun `Dialog preset="panel"` 的实际视觉形态未取证。
- 截图里「认证状态不可用」的具体成因是推断：浏览器参考页下可以确定，桌面端下需要看本机诊断日志。
- Pi `checkAuth()` 是否产生网络请求，z-pet 仓库内无法证实，单测全部用 mock。
- OpenCode 取的是 `dev` 分支当天快照，行号可能漂移；Rune 与 Electron 版的替换关系未找到公开资料。
- OpenBitFun 稀疏检出之外的五个组件（思考配置面板、默认模型槽位、标签字段、图像生成、智能路由）只读了文案与压缩产物。
- Codex 桌面 App 的服务商设置界面不开源，未取证。

## 来源

- OpenBitFun：[仓库](https://github.com/openBitFun/OpenBitFun)（MIT，v1.0.12 发布提交 `447d8fe`）、[`ModelSettingsPage.tsx`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx)、[`ModelPoolCardActions.tsx`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/app/scenes/settings/pages/ai/ModelPoolCardActions.tsx)、[`modelConnectionTestPlan.ts`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/infrastructure/config/components/modelConnectionTestPlan.ts)、[`models.json`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/locales/zh-CN/settings/models.json)、[`settingsRegistry.ts`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/app/scenes/settings/settingsRegistry.ts)、[`commands.rs`](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/apps/desktop/src/api/commands.rs)
- ZCode：[仓库](https://github.com/zai-org/ZCode)、[`InlineEditableProviderCard.tsx`](https://github.com/zai-org/ZCode/blob/v4.0.0/packages/ui/src/settings/model-provider-section/InlineEditableProviderCard.tsx)、[`ProviderStatusIndicator.tsx`](https://github.com/zai-org/ZCode/blob/v4.0.0/packages/ui/src/settings/model-provider-section/ProviderStatusIndicator.tsx)、[`provider-data-schema.ts`](https://github.com/zai-org/ZCode/blob/v4.0.0/packages/provider/src/config/provider-data-schema.ts)、[官方配置文档](https://zcode.z.ai/cn/docs/configuration)
- OpenCode：[仓库](https://github.com/anomalyco/opencode)、[`schema/connection.ts`](https://github.com/anomalyco/opencode/blob/2b8f912c8623a79688e236aa94d1e384fac3a325/packages/schema/src/connection.ts)、[Providers 文档](https://opencode.ai/docs/providers)、[`opencode-rune`](https://github.com/anomalyco/opencode-rune)
- DeepSeek Harness：[仓库](https://github.com/deepseek-ai/deepseek-harness)、[`ui-settings-models` 说明](https://github.com/deepseek-ai/deepseek-harness/blob/4b399c39a6d1479cd84ca591b4d7c88e24d38a96/packages/client/ui-settings-models/README.md)、[决策笔记：Web provider selection](https://github.com/deepseek-ai/deepseek-harness/blob/4b399c39a6d1479cd84ca591b4d7c88e24d38a96/.agents/notes/implemented/architecture/2026-10-29-web-provider-selection.md)
- Cherry Studio：[仓库](https://github.com/CherryHQ/cherry-studio)、[`useProviderConnectionCheck.ts`](https://github.com/CherryHQ/cherry-studio/blob/dd7245b048d5763abb68fec2e2e431d02948fbb1/src/renderer/pages/settings/ProviderSettings/hooks/providerSetting/useProviderConnectionCheck.ts)、[`modelHealthStatusCache.ts`](https://github.com/CherryHQ/cherry-studio/blob/dd7245b048d5763abb68fec2e2e431d02948fbb1/src/renderer/pages/settings/ProviderSettings/ModelList/modelHealthStatusCache.ts)
- Codex：[仓库](https://github.com/openai/codex)、[Authentication 文档](https://developers.openai.com/codex/auth)、[`config_toml.rs`](https://github.com/openai/codex/blob/afe555b9d3e95b4f58b247212565070f1555bc5d/codex-rs/config/src/config_toml.rs)
- z-pet 内部：[ZP-2026-0127](../../tasks/done/ZP-2026-0127-ai-settings-openbitfun-adoption.md)、[v1.0.6 采用证据](./ai-settings-openbitfun-adoption-2026-10-18.md)、[ZCode 连接与 Provider 配置调查](./zcode-provider-connection-research-2026-09-28.md)、[开源 Harness 的 Provider 与凭据边界调查](./open-source-harness-provider-credential-boundary-research-2026-09.md)
