ID: ZP-2026-0007
Kind: research
Priority: P3
Title: DComp 骨架动画 Roadmap（RA 系列）
Owner: qzq
Created: 2026-08-28
Updated: 2026-09-04
Scope: windows-renderer-rig
Source: 2026-08-28 动画构成方式分析（对话）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/tasks/deferred/ZP-2026-0006-dcomp-revival-roadmap.md、docs/tasks/deferred/ZP-2026-0008-dcomp-and-rig-animation-work-plan.md

# DComp 骨架动画 Roadmap（RA 系列）

> 评审状态：待用户评审，暂不提交
> 前置事实：dcomp-revival Wave 3 有条件 Go（DWM 合成 ≈0.8% GPU、应用零唤醒）、骨骼草案 `artifacts/rig/whale-chan/`（51 节点 / ≈49 DOF）、18-slot 套组已生成
> 关联：`docs/tasks/deferred/ZP-2026-0006-dcomp-revival-roadmap.md`（后端主线，本文不替代它，Wave 4 功能追齐照旧）

## 定位与核心主张

在 DComp 后端之上新增「程序化骨架动画」能力线。核心主张：

- 循环动画的主形态 = **关节参数轨道 + `IDCompositionAnimation` 由 DWM 合成线程补间**。补的是属性值（关节角/位移），不是中间位图。
- 帧缓存（预制菜机制）降级为**高光时刻兜底**，不是主播放格式。
- 视频大模型降级为**离线动作生产器**：产曲线、不产播放像素——解决"切片播放死板"的本质。
- 统一播放格式：cubic 多项式段轨道。四种来源（程序化正弦 / 关键帧 / 视频模型拟合 / 帧兜底之外的其余全部）都编译到它。

## 硬性约束（继承 + 新增）

- 继承 dcomp 线全部约束：GPU < 3% 判断线、空闲零 timer 唤醒零提交、实例轮替约定、与并行线共享文件互不改。
- 新增：软体层（后发/裙摆/围裙）与姿势解耦——`poses/*.json` 只含骨架关节，软体由次级模拟驱动；尾链/后发/裙摆三者相位必须错开；分层资产规范先行于切割作业。

## RA0 轨道链路验证（probe）

**目标**：证明「DWM 合成线程属性动画 + re-arm 循环」成立，这是全系列的地基。

- windows-rs 暴露面确认：`IDCompositionDevice::CreateAnimation` / `visual.SetAnimation` / transform 绑定（缺绑定则本地补 FFI，DCOMP API 表面小，风险低）。
- 轨道编译器 v0：正弦 → 三次多项式段（每周期 3-4 段近似）；re-arm 机制（长轨道编码 + 到期重挂一次 Commit）。
- 先不切割：对现有单一 surface（或其根 visual offset）挂 ±2px 垂直正弦。

**验收**：60s 观察窗内应用进程零 timer 唤醒、动画连续、Commit 次数 = re-arm 次数。

## RA1 首个切割关节 + 关键帧挥手

**目标**：单关节关键帧补间闭环，同时把最大一次性成本（资产切割）的规范踩出来。

- 切割规范 v1：图层命名、pivot 表（rig.json 节点）、遮挡补绘余量、输出格式；右臂单层先行（手动 + rembg 辅助）。
- 新增 arm visual：pivot = `shoulder_R` (597, 352)，z 序在躯干 surface 之上。
- `wave_greeting` 的 arm_R 轨道（先肩关节，逐步加肘腕），循环播放。

**验收**：挥手循环无跳变、层序正确；GPU/CPU 增量 < 0.5%。
**产出**：切割规范文档 + 轨道编译器 v1（关键帧 + easing → cubic 段）。

## RA2 全骨架待机（idle_breathe 完整落地）

**目标**：桌宠 90% 时间状态的完全程序化。

- 全量切割 15-20 层 + 遮挡补绘（**最大手工成本项，工期单独预估**）。
- Rust rig runtime：解析 rig.json → 建 visual 树 → pivot 表 → 轨道挂接。
- `idle_breathe` 全节点轨道化：呼吸/尾链三段相位正弦/后发微风/鳍耳/呆毛弹簧/裙摆微幅（软体层先用周期近似，真物理在 RA5）。

**验收**：对比静态宠物 GPU 增量 < 1%、显存 +≤ 15MB、空闲零唤醒；用户目测"活"感验收（相位错开的有机感是显式验收项）。

## RA3 关键帧动作库 + 过渡 + AI 触发

**目标**：动作进入状态机，聊天可触发。

- pose/clip schema 定稿（扩展 `poses/*.json`：保持式、周期式、一次性手势）。
- 过渡混合：手势 → 待机的 retarget/交叉淡化，无跳变。
- 接 `pet-action-dispatcher` intents：点头/挥手/开心等聊天触发，端到端 < 300ms。
- 坐姿 slot 构型反推第一批：鸭子坐 = hip 90° + knee 90° + ankle 20°，建立「18-slot ↔ 构型」对照表初版。

## RA4 视频模型动作生产管线（离线工具，可与 RA2/RA3 并行）

**目标**：一条"有机复杂动作"（如转身回眸）全流程入库。

- 视频生成（走现有中转平台能力调研）→ 关键帧抽取 → 关节角拟合辅助工具（人工修正位）→ 入库。
- 身份/风格一致性检查：拟合结果对比 rig rest pose 的合理性校验。

**验收**：该动作仅以参数轨道播放，可变速、可变幅，且待机循环不被污染。

## RA5 软体物理 + 帧兜底

**目标**：真物理软体与高光时刻兜底，收尾完整度。

- 后发/裙摆 Verlet 链，应用侧 20-30Hz 仅写 transform（骨架仍走 DWM 轨道，两层混用）。
- 预制菜帧缓存接入为兜底路径（整圈转身等非参数化时刻），与骨架切换无闪跳。
- 降级策略：设备丢失/低电量时的静止回退。

**验收**：综合 GPU 仍 < 3%；兜底触发无可见接缝。

## 明确不做（本轮）

3D 骨骼 / mesh 形变；裙摆布料碰撞精确解；音频同步；多角色同屏；脊背视图的完整后发链资产（仅保留隐藏锚点语义）。

## 依赖、顺序与决策点

- RA0 → RA1 → RA2 为串行硬依赖；RA4 纯离线可随时插入；RA3 与 dcomp 主线 Wave 4（功能追齐）的汇合顺序由用户决策；RA5 依赖 RA2。
- 每 wave 独立 commit + 文档回填（沿用项目惯例）；切割作业量在 RA1 结束后用实测数据重新预估 RA2 工期。
- 中止线：RA0 若发现 DWM 属性动画有不可接受的调度抖动（理论风险低），则整线降级为「应用侧 30Hz 属性写」形态，结论需回填本文。
