ID: ZP-2026-0051
Kind: feature
Priority: P1
Title: 风铃镇灯路因果与人物收束改版
Owner: qzq
Created: 2026-09-19
Updated: 2026-09-19
Scope: story-adventure
Source: docs/material/reports/windbell-narrative-research-2026-09-19.md
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: ZP-2026-0045, ZP-2026-0041, docs/product/小Z风铃镇故事设定.md

# 风铃镇灯路因果与人物收束改版

## 当前交接摘要

- 已完成：提交风铃镇叙事调查 `b2629975`，确认当前三个结局、接力路线的发现问题，以及“亲历灯的作用＋照明与人物关系分开收束”的候选方向。
- 本轮已完成：先落地低风险的内容与世界规则切片，让合理修灯后仍能继续理解并支持阿澈；开场文字改为先经历一段由灯引路的暗路；新增 `shared-support` 收束和回归测试。
- 后续：进行真实模型与新玩家盲玩，决定是否把地点从渡口扩展为完整荒野灯路，并再评估是否保留窗灯接力作为独立结局。

## 目标

让首次玩家能从经历而非作者解释理解灯的作用；让先解决物理故障的玩家仍可发现阿澈需要的是一次清楚、有限的求助；让结尾回响玩家实际完成的照明办法和人物互动。

## 本阶段验收

- 开场明确呈现小Z曾依靠一盏路灯辨认风铃镇入口，且不增加危险倒计时。
- 修灯、借灯或接力完成迎客后，仍可通过观察阿澈和明确协助行动完成独立的人物收束。
- 新的协助行动有明确事实、可重放、不会重复迎客或住宿奖励；旧路线与旧存档保持兼容。
- 建议按钮在迎客完成后优先展示仍未完成的人物行动；安静住宿路线继续成立。
- 先修灯后再执行人物收束时，结局为“灯亮以后，学会开口”，且不重复迎客或住宿奖励。
- 补充规则测试和真实模型盲玩记录；通过 `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules`（已知基线断链需单独注明）。

## 当前实现与验证

已修改 `content.ts`、`world.ts`、`turn.ts`、`types.ts` 及对应产品文档。新增开场暗坡经历、路灯因果、`ferrykeeper-supported` 知识和 `shared-support` 结局；旧四种迎灯视觉路线与旧存档重放保持不变。

- `npx vitest run src/story/adventure/*.test.ts`：5 个文件、109 项通过。
- `npm run build`：通过。
- `npm run docs:check`：通过。
- `npm run check:submodules`：通过。
- `git diff --check`：通过。
- 全量 `npm test` 曾发现控制台与桌宠设置相关的既有未提交工作区改动导致失败；本次 story 测试未复现失败，未修改这些文件。

## 非目标与风险

本阶段不立即新增地理位置、插画或全镇点灯机制；不把阿澈的求助改成危险事件；不删除已有修灯、借灯、接力和安静路线。若盲玩显示新增人物行动仍像隐藏按钮，再进入下一阶段重做地点与线索，而不是继续堆对白。
