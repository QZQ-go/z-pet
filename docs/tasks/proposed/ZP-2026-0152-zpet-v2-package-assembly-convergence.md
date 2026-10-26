ID: ZP-2026-0152
Kind: risk
Priority: P2
Title: zpet v2 包组装与导入流程收敛
Owner: qzq
Created: 2026-10-26
Updated: 2026-10-26
Scope: assets, authoring, packaging, tooling
Source: 手工组装 v2 包时的实测记录（香奈美基础套组）
Related: docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md, docs/architecture/assets/pet-suite-package-and-asset-store.done.md

# zpet v2 包组装与导入流程收敛

## 当前交接摘要

2026-10-26 制作香奈美基础套组（7 槽位）时，本地 aigc-platform 未运行，`zpet-hatch generate` 不可用，因此绕开hatch 手工组装 v2 包并成功导入。过程暴露下列工具链缺口；本次产物可用，但该路径不应成为常规做法。待排期收敛。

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
- hatch 的 slot profile 固定 18 个槽位且 required 全开，做不出 7 槽位的最小套组；qa 的 `required_missing > 0` 会直接判 fail，package 阶段无法通过。
- hatch 打包写出 legacy v1 manifest，v2 需要 `ops/convert-legacy-zpet.mjs` 转换；而 v2 自身没有构造入口。
- `zpet` CLI 只覆盖 v1（package / validate / preview / convert-legacy），没有 v2 的构造与校验命令。
- v2 契约里 `manifest.assets` 必须与 action group 的 material 引用严格一一对应（多一个或少一个都拒绝）、route target 不能悬空、token 必须命中白名单，这些只能靠读源码获知，手写极易出错。
- `diagnosePetSuitePackageManifest` 在全部检查通过后仍返回 `invalid-manifest`（该函数只用于包被拒后的原因分类），容易被误读成"包不合法"；缺少一个语义明确的 v2 结构校验入口。

## 目标

让"从一个参考图到可安装 v2 包"存在一条不依赖本地服务、且不需要手写 manifest 的受支持路径。

## 候选方向（未裁决）

- 为 `zpet` 增加 v2 的 `package` / `validate` 子命令，复用应用内的 sanitize + bundle 校验。
- 让 hatch 接受外部 provider 产出的图片目录（跳过 generate 阶段，从 bgremove 或 package 接入）。
- 让 hatch 支持自定义 slot profile 与 `required` 覆盖，使最小套组不必凑满 18 槽。
- 评估把 alpha 归一化并入 `bgremove` 导出，避免每个使用者各写一份脚本。

## 非目标

- 不改变"导入不自动切换活动套组"的现有边界。
- 不把 v1 兼容转换逻辑并入 v2 契约。
