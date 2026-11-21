ID: ZP-2026-0173
Kind: feature
Title: 桌宠包整包升级与单版本恢复
Owner: qzq
Created: 2026-11-21
Updated: 2026-11-21
Scope: suite-package-upgrade, recoverable-version, console, external-agent
Source: 用户发现升级桌宠包后还需另行删除旧套组，确认整包替换并保留一份可恢复版本，同时要求同步外部 Agent 接入能力
Depends-On: ZP-2026-0153, ZP-2026-0155
Related: docs/product/桌宠套组产品说明.md, docs/product/开放桌宠包格式.md, docs/architecture/assets/pet-suite-package-and-asset-store.done.md, docs/architecture/ai/companion-assistant-workspace.done.md, docs/design/control-console-ui-design.md, docs/KB/decisions/0010-live-zpet-install-without-confirmation.md

# 桌宠包整包升级与单版本恢复

## 当前交接摘要

2026-11-21：用户确认新增独立的“升级桌宠”能力，升级采用新包整包替换，并为每只桌宠保留一份可恢复版本，以应对升级失败或升级后无法使用；外部 Agent 接入服务也要能够执行升级。当前为 ready，可按本文实现，无需重新裁决普通导入是否覆盖、替换范围或恢复版本数量。

当前控制台与在线安装服务只支持追加新套组；外部 `pet-control` 管理协议支持查询、切换和删除，Pi typed app tools 支持包投递、检查、安装与安装状态查询。所有现有安装路径都保持“新增套组”语义。本任务增加独立升级与恢复语义，不能让普通安装因包 ID、名称或版本相同而改为覆盖。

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
| 包实例化 | importer 生成新 suite ID、安装新的 package asset refs，并追加 suite | `src/state/pet-preferences-suite-package.ts#importPetSuitePackage`、`src/suite/pet-suite-package-import.ts` |
| 在线安装 | 控制台、桌宠助理与外部投递使用 app-owned 安装 job，现有 commit 仅追加新 suite | `src/suite/pet-suite-package-install-service.ts#createPackageInstallService`、`src/pet-app/install-executor.ts`、`src-tauri/src/commands/install_jobs.rs` |
| 控制台 | 套组页头提供「导入桌宠包」，单卡提供切换、详情和低频菜单，无升级或恢复入口 | `src/console/app-rendering.ts`、`src/console/suite-panel.ts`、`src/console/panels.ts` |
| 本机资产 | installed asset store 使用 CAS 与 staging；孤儿回收按 suite library 引用统计 | `src/asset-store/pet-app-data-asset-store.ts`、`src/state/pet-preferences-bootstrap.ts` |
| 外部管理协议 | `ops:pet-control` 通过窄 management protocol 查询 / 切换 / 删除；安装复用 `ops:install-zpet` | `src/suite/pet-management-contract.ts`、`src/state/pet-suite-management.ts`、`src-tauri/src/commands/pet_management.rs`、`src/pet-app/management-executor.ts`、`ops/pet-control.mjs`、`ops/install-zpet.mjs` |
| 内置 Agent 工具 | Rust typed app-tools 合同与 Pi worker mirror 声明 `suite_package_install` 为新增套组，当前合同 v11 | `src-tauri/src/commands/assistant/app_tools.rs`、`src/assistant/assistant-app-tools.ts`、`ops/pi/app-tools.mjs` |
| Agent 操作指引 | 制作 Skill 与 zpet-guide 说明当前安装会创建新套组 | `.agents/skills/zpet-character-production/references/tools-app.md`、`src-tauri/resources/skills/zpet-character-production/references/tools-app.md`、`src-tauri/resources/skills/zpet-guide/references/app-operations.md` |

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

- [ ] 普通导入同名或同 `metadata.id` 的包仍创建新 suite，不覆盖现有套组。
- [ ] 对明确目标升级时，新包全部包管理字段生效，目标 suite ID 保持不变，活动套组保持不变。
- [ ] 用户在本机编辑过的包管理字段按已确认整包替换语义被替换；聊天历史、助理空间、凭据和应用级状态未被包或 recovery snapshot 覆盖。
- [ ] 每个目标最多有一份持久可恢复版本；连续成功升级只保留最近一次成功替换前的版本，不增长历史数量。
- [ ] 升级前校验失败、staging 失败、CAS/revision 冲突和提交失败均保留当前桌宠与既有恢复版本；无未引用半安装资产。
- [ ] commit outcome unknown、主窗口中断、应用重启和同 operationId 重试均可对账，既不丢失目标套组，也不发生重复替换或恢复槽误轮换。
- [ ] 恢复成功将上一版本完整恢复到同一 suite ID，并把恢复前 current 放入唯一 recovery slot；恢复失败保留 current 与可恢复版本。
- [ ] 不再被 current 或 recovery 引用的旧资产仅在 commit 确认后经安全 GC 回收；其他套组共享或引用的资产保留。
- [ ] 控制台能够区分新增、升级与恢复的阶段 / 终态，能查看并执行最近版本恢复。
- [ ] Pi typed app tools、worker mirror 和 `ops:pet-control` 均可显式升级和恢复；参数校验、capability discovery、幂等重试、状态查询和错误终态一致。旧 `install` 命令仍按新增语义工作。
- [ ] Skill 与 CLI 指引不再把升级描述为普通新增安装，亦不声称 metadata ID / version 会自动挑选覆盖目标。
- [ ] 聚焦替换 / 恢复 / 并发 / 崩溃恢复与外部协议测试通过，并通过仓库 `npm test`、`npm run build`、`npm run docs:check`；涉及 UI 的实现按 UI 工作流完成真实浏览器验收。

## 非目标

- 不自动从 metadata、桌宠名称或包版本猜测升级目标。
- 不合并本机编辑与作者包，不提供逐字段选择、diff merge 或多版本时间线。
- 不改变普通导入、Hatch 首次安装、外部 `install` 命令的默认新增行为。
- 不同步或替换聊天数据库、私人记忆、凭据、助理工作空间、用户授权、窗口与应用设置。
- 不实现在线市场、自动检查更新、自动下载或后台无用户意图更新。
- 不实现跨设备恢复或无限历史备份。

## 计划分步交付

1. 明确 recovery slot 的持久化与资产引用模型、CAS / journal / 对账状态机；以协议与状态转移测试先覆盖失败和重启路径。
2. 实现共享 package upgrade / restore 服务，并把替换、恢复、资产回收与现有导入 job / repository 边界正确组合。
3. 将控制台升级与恢复入口接入共享 job，补卡片 / 详情状态、失败恢复和键盘交互。
4. 扩展外部 management protocol / `ops:pet-control` 与 typed app tools / Pi worker。更新内置 Skill 源文档并生成应用资源副本。
5. 同步产品、架构、设计文档与导航；完成聚焦检查、全仓测试、构建、文档检查及真实入口验收。

## 风险与回滚

- **恢复数据不完整：** recovery snapshot 如果只保留偏好 JSON 而未固定其依赖资产，GC 可能使恢复版本变成空壳。恢复槽必须参与资产引用保护，并通过删除 / GC / 重启测试验证。
- **并发写入：** 升级期间另一个窗口可能编辑或删除目标。提交需以读取时 revision 和 suite identity 为前置条件，不允许静默覆盖较新的编辑。
- **跨文件事务：** suite preferences、installed asset index、recovery 数据不一定处于同一原子文件。使用 operation journal 与可重放对账，在 outcome unknown 时保留两版资源，直到能证明 canonical 落点。
- **协议不一致：** 管理 CLI、Rust broker、typed app tools 与 Pi worker 是镜像合同。版本、字段、能力声明和低敏结果需有一致性测试，旧入口保持原语义。
- **回滚条件：** 若出现 recovery 数据无法读回、提交结果无法对账、资产误删或旧普通导入行为变化，停止升级提交路径并以事务证据恢复 current / recovery；不得以继续 GC 清理失败现场。

## 长期结论回填

实现验收通过后更新 `docs/product/桌宠套组产品说明.md` 与 `docs/product/开放桌宠包格式.md` 的升级心智；更新 `docs/architecture/assets/pet-suite-package-and-asset-store.done.md` 的 replacement / recovery、资产引用与事务边界；更新 `docs/architecture/ai/companion-assistant-workspace.done.md`、外部 management / preferences 架构文档以及 `docs/design/control-console-ui-design.md` 的实际能力和入口。若跨文件提交与恢复事务形成新的长期决策，增加 ADR 并在本文关联，不以任务计划冒充已落地事实。
