ID: ZP-2026-0173
Kind: feature
Title: 桌宠包整包升级与单版本恢复
Owner: qzq
Created: 2026-11-21
Updated: 2026-11-21
Scope: suite-package-upgrade, recoverable-version, console, external-agent
Source: 用户发现升级桌宠包后还需另行删除旧套组，确认整包替换并保留一份可恢复版本，同时要求同步外部 Agent 接入能力
Depends-On: ZP-2026-0153, ZP-2026-0155
Related: docs/product/桌宠套组产品说明.md, docs/product/开放桌宠包格式.md, docs/architecture/assets/pet-suite-package-and-asset-store.done.md, docs/architecture/ai/companion-assistant-workspace.done.md, docs/design/control-console-ui-design.md, docs/KB/decisions/0010-live-zpet-install-without-confirmation.md, docs/KB/decisions/0012-suite-package-upgrade-recovery.md

# 桌宠包整包升级与单版本恢复

## 当前交接摘要

2026-11-21：完成本机单槽 recovery slot、升级/恢复 CAS 与 assets GC 引用保护，统一接入 app-owned jobs / evidence / journal；控制台按 suiteId 确认整包升级与恢复，Pi tools v12、外部 management `suite-restore`、外部 install CLI 显式 upgrade 及内置 Skill 指引均已同步。升级确认绑定对话框目标 revision 与包预览 SHA-256；pending 操作会禁用同 suite 的版本菜单项。普通导入仍新增套组。全仓 TS / Rust 测试、build、docs / skill 检查和三档浏览器布局验收通过。

开工基线曾仅支持新增套组：外部 `pet-control` 只能查询、切换和删除，Pi app tools 只提供包投递、安装与状态查询。以上为历史事实，不代表当前实现。长期事实已回填到本任务关联的 product、package / preferences / assistant architecture 与 console design 文档。

## 目标

让用户从“选新版包、安装为新桌宠、再手动删除旧桌宠”的多步操作，改为对某只已安装桌宠发起升级。升级用所选合法桌宠包完整替换该套组的包管理内容，保持套组身份，并保留一份可恢复版本。控制台、应用内桌宠助理和外部 Agent 管理入口共用同一套目标选择、事务、结果和恢复语义。

普通“导入桌宠包”仍然新增桌宠；升级必须由用户或 Agent 明确指定目标套组 ID，不能依据 `metadata.id`、名称或作者版本猜测目标。

## 已确认的产品规则

1. **整包替换。** 升级包中的套组名、`packageMetadata`、外观、动作组、动作路由、动作模板、图库成员、头像、persona、knowledge、interaction profile 与其他随包数据整体取代该目标的包管理内容。不做字段合并，也不保留旧包内容中的局部修改。升级成功后，套组不再需要用户手动删除旧副本。
2. **套组身份连续。** 保留被升级套组的本机 `suiteId`，活动套组仍为原套组；升级不自动切换或激活其他桌宠。新包的名称与公开包元数据应用到当前套组。
3. **一份恢复版本。** 每只套组最多保存一个升级前的可恢复版本，包含恢复包管理内容所需的资源。每次成功升级后，该槽位保存本次被替换版本，并淘汰更早的恢复版本。升级失败不得替换当前套组，也不得丢弃既有恢复版本。
4. **恢复操作。** 用户可将最近一份恢复版本恢复到同一个 `suiteId`。恢复按整包事务执行，失败时当前套组和恢复版本均可用。成功恢复后，原当前版本进入唯一恢复槽位，使当前版本与最近版本仍可互换；不建立无界历史。
5. **本机数据边界。** 与开放包无关的本机聊天历史、助理空间、凭据、窗口状态和应用级设置不由升级包读写或覆盖。除非明确属于套组包字段，不把这些状态复制进恢复包。
6. **安全失败。** 目标不再存在、策略不允许编辑、revision 冲突、包校验失败、资产写入失败、偏好提交失败或恢复包损坏时，操作返回可识别终态，当前可用套组保持可运行。提交状态未知时先用 operation identity / journal / 提交证据对账，未确认前不得删除旧资源或恢复副本。
7. **外部 Agent 必须显式升级。** 普通 `suite_package_install` / `ops:install-zpet install` 继续新增套组。升级工具需要显式 `suiteId`，接受同一在线 job 的幂等 operation identity，并支持查询待处理和终态；不能让 Agent 直接改 preferences、asset index 或安装回执文件。

## 当前事实与入口

| 领域 | 当前事实 | 相关代码 / 文档 |
| --- | --- | --- |
| 产品导入语义 | 导入默认新增，同名追加编号，重复导入继续创建副本；`metadata.id` 不参与本机覆盖或去重 | `docs/product/桌宠套组产品说明.md`、`docs/product/开放桌宠包格式.md` |
| 包实例化 | 普通 importer 生成新 suite ID 并追加；显式 `replaceSuiteId` 才保留目标 ID 替换，不读写恢复字段到 portable package | `src/state/pet-preferences-suite-package.ts#importPetSuitePackage`、`src/suite/pet-suite-package-import.ts` |
| 在线事务 | 新增、升级与恢复共用 app-owned jobs；升级绑定 target / package SHA-256 / expected revision，恢复绑定 target / revision，由 main executor CAS 提交并用 evidence / journal 对账 | `src/suite/pet-suite-package-install-service.ts#createPackageInstallService`、`src/pet-app/install-executor.ts`、`src-tauri/src/commands/install_jobs.rs` |
| 控制台 | 页头「导入桌宠包」只新增；单卡菜单支持包摘要、整包升级、恢复上一版本、损坏槽及 pending 状态 | `src/console/panels.ts#renderPetSuitePanel`、`src/console/suite-panel.ts#mountSuitePanelInteractions` |
| 本机资产 | installed asset store 使用 CAS 与 staging；孤儿回收按 suite library 引用统计 | `src/asset-store/pet-app-data-asset-store.ts`、`src/state/pet-preferences-bootstrap.ts` |
| 外部管理协议 | `ops:pet-control` 增加显式 `suites restore <suiteId>`；`suites upgrade` 经 package-operation capability 提交 app-owned job；旧实例返回 unsupported | `src/suite/pet-management-contract.ts`、`src/state/pet-suite-management.ts`、`src-tauri/src/commands/pet_management.rs`、`ops/pet-control.mjs`、`ops/install-zpet.mjs` |
| 内置 Agent 工具 | Pi typed app-tools 合同 v12；install 仍新增，upgrade / restore 是显式 suiteId 操作，status 返回 operationKind | `src-tauri/src/commands/assistant/app_tools.rs`、`src/assistant/assistant-app-tools.ts`、`ops/pi/app-tools.mjs` |
| Agent 操作指引 | canonical 制作 Skill 与 zpet-guide 区分导入新增、升级整包替换和恢复槽交换 | `.agents/skills/zpet-character-production/references/tools-app.md`、`src-tauri/resources/skills/zpet-character-production/references/tools-app.md`、`src-tauri/resources/skills/zpet-guide/references/app-operations.md` |

包的 `metadata.version` 当前只是作者填写的字符串，没有排序规则；升级目标由用户显式选择的本机 suite ID 决定，版本号只用于结果展示，不作为比较或冲突裁决条件。

## 实施范围

### 1. 可恢复版本与替换事务

- 设计受限的一份 recovery slot，归属于目标 `suiteId`，存储包管理 suite snapshot 和恢复所需的资产。恢复副本必须能跨应用重启使用，不能只保留内存快照或原包临时路径。
- 先验证包并将新资源写入隔离 staging；准备替换 suite 与 recovery snapshot 后，通过现有 repository / operations 写入边界以 CAS 提交。升级或恢复提交是一个对外原子结果。
- 成功提交后才可回收不再被当前 suite 或唯一 recovery slot 引用的资源。共享资产、并发修改和跨窗口刷新均按现有 asset-store 引用 / CAS 规则处理。
- 通过持久 journal 或等价事务证据覆盖写入前、staging、canonical commit、提交结果未知和清理阶段。失败清理只清理由本 operation 拥有且未被任何已提交状态引用的资源。
- 对已有无恢复槽的套组，首次升级成功时创建唯一恢复槽。升级失败仍不产生半成品恢复槽。损坏的恢复槽应给出明确状态，禁止将它当成可恢复成功。
- 恢复成功时在同一事务中交换 current 与 recovery 内容；若有并发变化，revision 不符则拒绝并要求重新读取状态。

### 2. 控制台升级与恢复

- 保持套组库页头「导入桌宠包」新增套组语义。
- 在可升级套组的对象操作中提供「升级桌宠」，明确目标套组后选择 `.zpet` / `.zip`。呈现目标桌宠、包名称 / 作者 / 版本和将整包替换的含义；本机包编辑会被替换。
- 按用户已确认的 ADR 0010 原则复用 app-owned 在线 job；状态展示能区分新增安装、升级和恢复，不能把 pending 报成失败。
- 最近恢复版本可用时提供「恢复上一版本」操作，并展示恢复目标及其名称 / 版本信息。不可恢复、升级运行中或目标状态冲突时禁用或解释原因。
- 提交前若目标 suite 已删除、不可编辑或快照 revision 已变化，拒绝执行并保留当前 UI 与数据。
- 关闭窗口或重启不能取消已接受 job；结果从持久状态恢复，刷新后可看见正确 suite 与 recovery slot。

### 3. 应用内与外部 Agent 能力

- 为 typed app tools 增加明确的升级 / 恢复语义，或为协议兼容提出并验证等价合同；新能力发现、严格参数白名单、target `suiteId`、job summary、低敏终态结果、错误码和 operation status 均需完整定义。
- Agent 可先通过 `suite_list` 确认目标，再对明确选择的包执行升级，并通过 operationId 查询终态。升级不会从普通 `suite_package_install` 隐式触发，也不改变 active suite。
- 扩展 `ops:pet-control` 的能力发现与命令，支持外部 Agent 对目标 suite 提交升级、恢复最近版本及查询结果；仍由运行中的应用作为唯一 canonical / asset / recovery 写入者。
- 升级与恢复请求绑定 `operationId`、target `suiteId`、包 payload hash（升级）及提交前置 revision；同 ID 不同目标 / 内容必须拒绝。断线重试返回同一 job，不重复替换或轮换恢复槽。
- 同步 Rust broker 与 Node worker 合同、能力清单和测试。评估并更新 typed app-tool 合同版本、management protocol 能力版本或扩展命令声明，旧客户端应能正确识别不支持的新命令。
- 同步内置制作 Skill、zpet-guide 与 CLI help，区分“导入新增”“升级替换”“恢复上一版本”的准确语义。由源 Skill 更新后运行仓库同步工具，不直接编辑生成副本作为唯一来源。

## 验收标准

- [x] 普通导入同名或同 `metadata.id` 的包仍创建新 suite，不覆盖现有套组。
- [x] 对明确目标升级时，新包全部包管理字段生效，目标 suite ID 保持不变，活动套组保持不变。
- [x] 用户本机包管理字段按整包替换语义被替换；聊天历史、助理空间、凭据和应用级状态不在 portable package 或 recovery snapshot 内。
- [x] 每个目标最多一份持久可恢复版本；连续成功升级覆盖为最近一次前版；restore 后 current 与 slot 互换。
- [x] 校验 / 写资产 / CAS / revision 失败保留 current 与已有 slot；journal cleanup 只回收未被已提交快照引用的 operation assets。
- [x] commit outcome unknown、主窗口重载 / 应用重启和同 operationId 重试使用 repository receipt、install evidence 与 journal 对账，不重复替换或轮换。
- [x] 恢复成功写回同一 suite ID 并将恢复前 current 放入唯一 slot；损坏快照有独立状态且拒绝执行。
- [x] 资产 GC 统计 current 与 recovery snapshots，并保留其他套组仍引用的共享资源。
- [x] 控制台区分新增、升级与恢复阶段 / 终态，显示包名称、作者、版本、整包替换含义、可恢复与损坏状态；pending 同 suite 作业禁用重复版本操作。
- [x] Pi typed app tools / worker mirror 与 `ops:pet-control` 支持显式升级和恢复、严格白名单、capability discovery、幂等状态查询和识别错误；旧 install 继续新增。
- [x] Skill 与 CLI 指引区分导入新增、整包升级和上一版本恢复，不按 metadata ID / version 猜目标。
- [x] `npm test`、`npm run build`、`cargo test`、`npm run docs:check`、`npm run skills:check` 与真实控制台三档浏览器验收均通过。

## 非目标

- 不自动从 metadata、桌宠名称或包版本猜测升级目标。
- 不合并本机编辑与作者包，不提供逐字段选择、diff merge 或多版本时间线。
- 不改变普通导入、Hatch 首次安装、外部 `install` 命令的默认新增行为。
- 不同步或替换聊天数据库、私人记忆、凭据、助理工作空间、用户授权、窗口与应用设置。
- 不实现在线市场、自动检查更新、自动下载或后台无用户意图更新。
- 不实现跨设备恢复或无限历史备份。

## 完成的交付

- Recovery slot 随本机 preferences 持久化；CAS / journal / evidence 与资产 GC 引用保护覆盖 upgrade / restore。
- 共享在线 job executor 支持 create-new、explicit upgrade、restore swap，并绑定目标、revision 与升级预览 SHA-256。
- 控制台对象菜单、包摘要确认、单槽恢复、损坏提示、pending 禁用、失败反馈与键盘焦点恢复已接入。
- Management restore、外部 CLI upgrade、Pi typed tools v12 / worker mirror 和生成后的 Skill 资源同步。
- 产品、package / preferences / assistant architecture、控制台设计与任务导航均已回填。

## 验收与证据

- 2026-11-21 `npm test`：416 files，5960 passed、1 skipped；覆盖普通导入、连续套槽轮换 / 恢复 / CAS 冲突、资产引用 GC、控制台、Agent 合同与外部 CLI。
- 2026-11-21 `cargo test`：722 passed、0 failed、17 ignored；编译输出另有既存 `private_interfaces` 和 `dead_code` warning。
- 2026-11-21 `npm run build`、`npm run docs:check`、`npm run skills:check` 均通过。Vite 有 app chunk 超过 500 kB 的既存建议；Docs check 仅报告无关任务 ZP-2026-0161 的更新时间提醒。
- 浏览器入口 `http://127.0.0.1:1422/?view=console-smoke&scenario=suite-list&section=suite`，DPR 1，viewport `1100x760`、`820x620`、`560x420`：document scrollWidth 均等于 viewport width，suite main 无横向溢出。窄窗菜单 rect `[389,249]-[531,399]` 完全位于 560x420 视口；打开后焦点进入 menuitem，Escape 后返回原 trigger。确认对话框元数据、覆盖说明、焦点与 Tab 回环由控制台单测覆盖；截图仅为临时浏览器产物，不入 Git。

## 风险与回滚

- **恢复数据不完整：** recovery snapshot 如果只保留偏好 JSON 而未固定其依赖资产，GC 可能使恢复版本变成空壳。恢复槽必须参与资产引用保护，并通过删除 / GC / 重启测试验证。
- **并发写入：** 升级期间另一个窗口可能编辑或删除目标。提交需以读取时 revision 和 suite identity 为前置条件，不允许静默覆盖较新的编辑。
- **跨文件事务：** suite preferences、installed asset index、recovery 数据不一定处于同一原子文件。使用 operation journal 与可重放对账，在 outcome unknown 时保留两版资源，直到能证明 canonical 落点。
- **协议不一致：** 管理 CLI、Rust broker、typed app tools 与 Pi worker 是镜像合同。版本、字段、能力声明和低敏结果需有一致性测试，旧入口保持原语义。
- **回滚条件：** 若出现 recovery 数据无法读回、提交结果无法对账、资产误删或旧普通导入行为变化，停止升级提交路径并以事务证据恢复 current / recovery；不得以继续 GC 清理失败现场。

## 长期结论回填

长期结论已回填到产品、package / preferences / assistant architecture 与 console design；跨文件恢复槽、CAS 与 GC 边界记录在 [ADR 0012](../../KB/decisions/0012-suite-package-upgrade-recovery.md)。
