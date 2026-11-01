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

2026-11-01 运行环境建议修订：0158 不再把构包器限定为 Node。作者工作优先复用现有 Python 工具，运行环境由应用托管；canonical v2 校验继续复用主应用 TS parser，经独立打包的 Node 适配交接，不在 Python 复制成功判定规则。先验证双平台解释器和必要依赖分发；rembg/模型应与已有透明图构包解耦。此项是用户提出语言选择疑问后的计划建议，具体分发方式仍待验证，未修改工具实现。

2026-10-31 开发计划关联：[ZP-2026-0158](../doing/ZP-2026-0158-skill-execution-and-pet-authoring.md) 将本任务的“已有图片 → 带 persona/lore 与版本的 v2 包 → canonical parser 校验”作为首个桌宠自助创作闭环依赖。本任务继续唯一承接构包器与共享契约实现，0158 负责宿主执行、分发接线、图片和安装交接，不另建平行 builder；具体消费合同见其阶段 A/C。当前仍为 proposed，关联计划不表示实现已启动或独立工具仓库已交付。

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

## 候选方向（未裁决）

- 为 `zpet` 增加 v2 的 `package` / `validate` 子命令，复用应用内的 sanitize + bundle 校验。
- 让 hatch 接受外部 provider 产出的图片目录（跳过 generate 阶段，从 bgremove 或 package 接入）。
- 让 hatch 支持自定义 slot profile 与 `required` 覆盖，使最小套组不必凑满 18 槽。
- 评估补齐 alpha 归一化：2026-10-27 核对 `bgremove/core.py` 已将低 alpha（≤8）归零，主体 250–254 → 255 仍需单独评估，避免重复实现已有处理。
- 提供执行入口、版本与依赖就绪检查，并与 [ZP-2026-0153 在线安装服务](../done/ZP-2026-0153-live-zpet-install-service.md)按产物协议衔接。

## 非目标

- 不改变"导入不自动切换活动套组"的现有边界。
- 不把 v1 兼容转换逻辑并入 v2 契约。
