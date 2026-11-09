ID: ZP-2026-0152
Kind: risk
Priority: P2
Title: zpet v2 包组装与导入流程收敛
Owner: qzq
Created: 2026-10-26
Updated: 2026-11-01
Scope: assets, authoring, packaging, tooling
Source: 手工组装 v2 包时的实测记录（香奈美基础套组）
Related: docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md, docs/architecture/assets/pet-suite-package-and-asset-store.done.md

# zpet v2 包组装与导入流程收敛

## 当前交接摘要

2026-11-01 验收收尾（转入 done）：目标句“让‘从一个参考图到可安装 v2 包’存在一条不依赖本地服务、且不需要手写 manifest 的受支持路径”已按下方实施记录落地并验收；原缺口清单全部闭环或裁决（打包入口统一、v2 判定入口、版本缺口、就绪诊断、rembg 解耦），历史缺口正文与裁决记录保留在下方供追溯。发行形态（干净环境端到端、受管解释器分发、宿主接线）属 [ZP-2026-0158](../verifying/ZP-2026-0158-skill-execution-and-pet-authoring.md) B/C/E 的验收，不在本任务范围；后续组件契约演进（如 interactionProfile 来源词表扩展、多素材池 config）另开任务或并入 0158 消费侧。

2026-11-01 实施落地（当日转入 doing）：目标路径“已有透明图 → 可安装 v2 包，不依赖本地服务、不手写 manifest”已具备受支持实现，双仓交付。

- 主仓库（z-pet `7ab62987`）：canonical 校验 Node 适配 `ops/zpet-canonical-validate.mjs`（dev 入口）+ `npm run build:authoring` 产出自包含 `dist-authoring/zpet-canonical-validate.mjs` 与 sha256 组件清单；结果契约冻结 `contracts/zpet-canonical-validation.v1.json`（`ok` = canonical `parsePetSuitePackageArchive` / `createPetSuitePackageBundleFromEntries` 判定，`issue` = diagnose 被拒分类，附低敏投影）。10 个适配测试（含目录 / wrapper、CLI 退出码、契约 example 一致性）。
- 工具仓库（z-pet-tool `df739ff` + `bccdefc`）：`bgremove/zpet_v2.py` 承接 v2 构建块共享核心（interaction 合同、绑定 / 路由推导、portable group、确定性 archive writer；hatch 改为同源导入，73 个既有测试不变形通过）与 `zpet assemble` 装配器——`zpet-authoring-config` v1（槽位→透明图、必填 metadata.version、文件名 `-v<版本>` 一致性、可选 interaction/persona/lore/avatar），原子写包、默认拒绝覆盖、`zpet-assemble-report` v1 报告；包合法性不在 Python 复制，写包后交 canonical 适配判定，不通过即删产物留报告。`zpet validate`/`package` 对 v2 自动走 canonical 门（v1 行为不变），新增 `zpet doctor` 就绪检查；hatch `prepare --package-version` 关闭包内版本为空的缺口；rembg 降为可选 extra（assemble/validate/doctor 不需要模型栈）。
- 跨仓验收（macOS，2026-11-01）：7 槽中文工程（鲸鱼娘 fixture，含 interaction/persona/lore）→ assemble → 真实 canonical 适配 passed → `ops/check-zpet-package.mjs` 独立投影断言通过（7 素材 / 7 组 / 8 路由 / persona+lore 检出 / 版本一致）；篡改悬空路由后 `zpet package` v2 目录被 canonical 拒绝、产物删除、退出 1。工具仓库 86 测试通过（含 2 个真适配器集成用例，经 `ZPET_CANONICAL_VALIDATOR_TEST` 启用）。已知取舍：assemble 带 profile 时 `interactionProfile.origin` 沿用 hatch 词表写 `hatch-profile`，无 profile 不写摘要块（词表属 hatch 合同，路由以 `actionRoutes` 为准）。

剩余（不阻塞 0158 的 C 消费）：干净发行环境的端到端验收与双平台解释器 / 依赖分发接线归 [ZP-2026-0158](../verifying/ZP-2026-0158-skill-execution-and-pet-authoring.md) B/C/E（本任务只交付组件与契约）；受管 Python 首版随包方向已由 [ADR 0011](../../KB/decisions/0011-managed-python-distribution.md) 确认，实施与验收仍归 0158。`zpet preview` 对 v2 只读 manifest 头，不做合法性展示。

## 历史推进记录

以下保留原始建议与缺口语境；当时的 proposed、分发待定等描述已由当前交接摘要和 ADR 0011 取代。

2026-11-01 运行环境建议修订：0158 不再把构包器限定为 Node。作者工作优先复用现有 Python 工具，运行环境由应用托管；canonical v2 校验继续复用主应用 TS parser，经独立打包的 Node 适配交接，不在 Python 复制成功判定规则。先验证双平台解释器和必要依赖分发；rembg/模型应与已有透明图构包解耦。此项是用户提出语言选择疑问后的计划建议，具体分发方式仍待验证，未修改工具实现。（2026-11-01 注：rembg 已 extra 化，其余按此落地。）

2026-10-31 开发计划关联：[ZP-2026-0158](../verifying/ZP-2026-0158-skill-execution-and-pet-authoring.md) 将本任务的“已有图片 → 带 persona/lore 与版本的 v2 包 → canonical parser 校验”作为首个桌宠自助创作闭环依赖。本任务继续唯一承接构包器与共享契约实现，0158 负责宿主执行、分发接线、图片和安装交接，不另建平行 builder；具体消费合同见其阶段 A/C。当前仍为 proposed，关联计划不表示实现已启动或独立工具仓库已交付。

2026-10-26 制作香奈美基础套组（7 槽位）时，本地 aigc-platform 未运行，`zpet-hatch generate` 不可用，因此绕开hatch 手工组装 v2 包并成功导入。过程暴露下列工具链缺口；本次产物可用，但该路径不应成为常规做法。待排期收敛。

2026-10-27 只读复核补充：应用已有运行中导入链路，停机要求属于 0148 离线运维脚本；外部 Agent 缺少独立于聊天回合的公共安装服务。消费侧已获维护者确认并提升为 [ZP-2026-0153](../done/ZP-2026-0153-live-zpet-install-service.md)：运行中自动校验/入库，取消最终确认，不自动切宠。本任务继续聚焦制作侧，维持 proposed；两者通过包契约衔接，在线安装可先用合法包独立验收。独立工具链本地 checkout `eabfbf6` 与原记录有部分出入：Hatch builder 已为 v2，通用 zpet CLI 仍为 v1；默认 18 槽为 17 required + 1 optional，但不支持自定义 profile。以下历史制作步骤保留，缺口按该复核区分。未运行生成或端到端兼容验收。

2026-10-31 制作 skill 治理补充：当前 Hatch builder 的包内 `metadata.version` 仍为空、package CLI 无版本参数；新工程规范要求版本文件名与包内版本一致，通用构包能力应补齐这一缺口。ZP-2026-0156 已在工具适配中明确候选包与版本交付区别，本任务继续承接工具实现。

同日工具覆盖复核：独立图片处理、批量生图和包展开已有实现，现已在公共 skill 的 [本地工具索引](../../../.agents/skills/zpet-character-production/references/tools-local.md) 中具名路由；不要作为“缺少工具”重复开发。普通色键和纯缩放/编码当前提供 Python 函数，尚无对应独立 CLI。现有角色构包器能按配置打 v2，但固定动作 specs 不构成通用自由动作装配器。Hatch 已接受有界 **interaction profile** 来改路由，仍不接受自定义 **slot profile**；`zpet-generate` 尚无画风路线编译入口，应用 Hatch 也不收多参考图、任意母版或模型选择。执行器对已归档画风输入契约的支持仍需实际落地，不能以 skill 已收录路线代替。

## 现状

手工路径实际执行的步骤：

1. Grsai 直连生成 7 张素材原图（hatch 的 provider 链路不可用）
2. `bgremove` 抠图，另外自写脚本做 alpha 归一化（主体 250–254 → 255、背景 ≤8 → 0）
3. 手写 `manifest.json`（v2）：`appearanceRefs`、`actionGroups.groups`、`actionRoutes.routes`、`assets` 全部手工构造
4. 手工计算每个 asset 的 `size` 并 zip 成 `.zpet`
5. 自写 vite-node 脚本调用 `sanitizePetSuitePackageManifest` / `parsePetSuitePackageArchive` 自行验证
6. `npm run ops:import-zpet -- --apply` 导入

## 缺口

- `zpet-hatch generate` 强依赖本地 aigc-platform；服务不在时整条产线不可用，也没有"外部图片导入"入口。
- hatch 的 slot profile 固定 18 个槽位（2026-10-27 本地源码核对为 17 required + 1 optional），不接受自定义 profile，做不出受支持的 7 槽位最小套组；qa 的 `required_missing > 0` 会直接判 fail，package 阶段无法通过。
- 打包入口版本分裂：2026-10-27 核对独立工具链 checkout `eabfbf6` 的 `bgremove/hatch.py` 已构造 v2 manifest，原记录“hatch 只写 legacy v1”不适用于该源码；通用 `bgremove/zpet.py` / `zpet_cli.py` 仍以 v1 为基线。需核对实际执行版本并统一受支持入口，不能把存在 v2 builder 等同于完整路径已验收。
- `zpet` CLI 只覆盖 v1（package / validate / preview / convert-legacy），没有 v2 的构造与校验命令。
- v2 契约里 `manifest.assets` 必须与 action group 的 material 引用严格一一对应（多一个或少一个都拒绝）、route target 不能悬空、token 必须命中白名单，这些只能靠读源码获知，手写极易出错。
- `diagnosePetSuitePackageManifest` 在全部检查通过后仍返回 `invalid-manifest`（该函数只用于包被拒后的原因分类），容易被误读成"包不合法"；缺少一个语义明确的 v2 结构校验入口。
- 工具就绪检查不足：2026-10-27 发现本机默认 editable CLI 的源码路径仍指向已移除的旧子目录，独立源码迁出后 `bgremove` 无法从该环境解析；运行实例可能使用命令覆盖，尚未核验。本机安装事实应推动明确的入口/版本/依赖诊断，不作为所有用户都遇到的故障。

## 目标

让"从一个参考图到可安装 v2 包"存在一条不依赖本地服务、且不需要手写 manifest 的受支持路径。

## 候选方向裁决（2026-11-01）

- [x] `zpet` v2 判定入口：未按“Python 复用 sanitize + bundle 校验”实施，改为 canonical Node 适配（`zpet-canonical-validation` v1）；`zpet validate`/`package` 对 v2 路由到该适配，v1 保持本地。
- [x] 外部图片入口：`zpet assemble` 从 authoring config + 透明图直接构包，不经过 hatch generate（也不依赖本地 aigc-platform）。
- [x] 自定义槽位集：assemble 只要求 `idle` + 合法 visual slot 集合，不受 hatch 18 槽限制（hatch profile 自身不变，见下）。
- [x] alpha 归一化：维持 2026-10-27 结论——`bgremove/core.py` 低 alpha 归零已覆盖，主体 250–254 → 255 不另做；assemble 不重复处理，输入按原字节入包。
- [x] 就绪检查：`zpet doctor`（python/Pillow/node/适配/rembg-optional）；应用侧 `authoring_check`（0158 A）已另有合同。
- 与 [ZP-2026-0153 在线安装服务](../done/ZP-2026-0153-live-zpet-install-service.md)的衔接维持包协议：assemble 产物即合法 `.zpet`，可经 inbox / `ops:install-zpet` 交付。

hatch 自身的 18 槽 profile 未改动（属生成产线语义，装配需求由 assemble 承接），这是裁决而非缺口。

## 非目标

- 不改变"导入不自动切换活动套组"的现有边界。
- 不把 v1 兼容转换逻辑并入 v2 契约。
