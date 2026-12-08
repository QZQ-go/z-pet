ID: ZP-2026-0201
Kind: research
Title: 轻量图片桌宠运行时竞品源码研究
Owner: qzq
Created: 2026-12-07
Updated: 2026-12-07
Scope: lightweight-pet-runtime
Source: pet-lightweight-runtime-architecture-2026-12-07

# 轻量图片桌宠运行时竞品源码研究

## 当前交接摘要

已完成 CrossPet、NekoAI、VPet、Shijima-Qt 四个对象的源码深度报告和一份横向综合，固定源码版本、关键入口、缓存/调度取舍与覆盖局限。材料已加入 `docs/material/README.md`，`npm run docs:check` 通过。调查未运行竞品，也没有同机性能测量，因此不能据此认定哪个实现的实际能耗或资源占用更优。

## 目标与验收标准

- 每个深度研究对象独立成篇，来源链接到仓库、固定提交或精确源码文件。
- 至少覆盖窗口/渲染调度、空闲行为、图片装配格式与缓存策略、动画/状态路由、模块边界和可观察的取舍。
- 报告明确哪些做法可映射到 z-pet 的现有架构问题，哪些不适用或有额外成本。
- 与 [轻量运行时架构讨论稿](../../material/reports/pet-lightweight-runtime-architecture-2026-12-07.md) 和既有竞品资料交叉引用，不把外部调查提升成架构决定。
- 更新 `docs/material/README.md` 并通过 `npm run docs:check`。

## 计划与完成范围

1. 固定项目候选、公开源码基线并并行检查各项目运行时实现。已完成，覆盖 CrossPet、NekoAI、VPet 与 Shijima-Qt。
2. 整理每个项目的架构、优势、代价、源码锚点和未验证边界。已形成四份专项材料。
3. 对照 z-pet 当前讨论稿提炼可验证的借鉴点，完成横向技术综合、报告索引和文档检查。已完成。

## 验收证据与收尾记录

- [CrossPet 图片桌宠运行时与装配架构调查](../../material/reports/crosspet-lightweight-pet-runtime-research-2026-12-07.md)
- [NekoAI 图片桌宠运行时与素材装配调查](../../material/reports/nekoai-sprite-pet-runtime-research-2026-12-07.md)
- [VPet 原生序列帧运行时研究](../../material/reports/vpet-native-sprite-runtime-research-2026-12-07.md)
- [Shijima-Qt 图片桌宠运行时源码研究](../../material/reports/shijima-qt-sprite-runtime-research-2026-12-07.md)
- [轻量图片桌宠运行时竞品横向技术综合](../../material/reports/lightweight-pet-runtime-competitor-synthesis-2026-12-07.md)
- `npm run docs:index` 已更新任务索引；`npm run docs:check` 通过。
- 性能对比、进程采样、实际电量和帧间响应均不在本轮证据内，所有报告已显式标出这一边界。
