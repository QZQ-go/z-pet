ID: ZP-2026-0065
Kind: bug
Priority: P1
Title: Hatch 抠图产物被透明边界判定误判为贴边
Owner: qzq
Created: 2026-09-21
Updated: 2026-09-26
Scope: tooling,hatch-authoring
Source: 乌尔比安套组 authoring，2026-09-21
Parent: -
Children: -
External-Issue: -
Severity: 阻断 hatch qa / package；18/18 素材全部误判
Depends-On: -
Related: docs/tasks/deferred/ZP-2026-0001-hatch-authoring-pipeline-roadmap.md, docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md

# Hatch 抠图产物被透明边界判定误判为贴边

## 问题

`zpet-hatch bgremove` 产出的 final 素材，直接送 `zpet-hatch qa` 会 100% 失败：所有素材报 `transparent_bounds_touch_edge`，`run-summary.json` 为 `status=fail`、`asset_ok=0`，因此 `package` 阶段被 blocking 检查拦下，整条 hatch pipeline 无法产出 `.zpet`。

实际画面并没有贴边。以 `idle` 为例，肉眼可见的图形边界在 `(193, 68)-(968, 1479)`，距离 1152×1536 画布四边均有 57px 以上留白。

## 复现

2026-09-21 真实 authoring run（`/Users/qzq/Desktop/z-pet-乌尔比安/hatch-run`，18 个 slot，raw 由 ICU 生图产出，非本缺陷变量）：

```bash
cd tools/z-pet-tool
uv run zpet-hatch bgremove --run-dir <run> --resume   # final=18/18
uv run zpet-hatch qa --run-dir <run>
# => status=fail assets=0/18 required=17/17，18 张 issues 均为 transparent_bounds_touch_edge
```

## 取证数据

真实 rembg 输出（直接取 `bgremove` 结果，未经任何后处理）：

| 素材 | `alpha.getbbox()` | 边框杂散像素 | 边框 alpha 取值 | 画面内 alpha 1-8 |
| --- | --- | --- | --- | --- |
| idle | `(0, 0, 1152, 1536)` | 6 | 仅 `1` | 12,063 px（0.682%） |
| rest-phone | `(0, 0, 1152, 1536)` | 6 | 仅 `1` | 15,787 px（0.892%） |
| feedback-head-pat | `(0, 0, 1152, 1536)` | 6 | 仅 `1` | 12,375 px（0.699%） |
| working | `(0, 0, 1152, 1536)` | 6 | 仅 `1` | 15,079 px（0.852%） |

- 边框 5376 个像素中，非零 alpha 只有 6 个，取值全部为 `1`；边框上 `alpha >= 2` 的数量为 0。
- 6 个杂散点位置在不同素材间完全一致（上边 1 个、下边 1 个、左边 2 个、右边 2 个，含左上角重复计数），属于固定位置产物而非随机噪声。
- 按阈值过滤后边界完全正常：同一张图 `alpha > 8` 的 bbox 为 `(193, 68, 968, 1479)`，18 张素材在阈值 8 / 16 / 32 下均不触边。

已排除的两个假设：

- **不是输入背景不够白。** 生成 raw 的背景是 253-254 的微灰白；把与边框连通的近白像素刷成纯白 (255,255,255) 后重新抠图，`alpha > 8` 的 bbox 与刷白前完全一致，杂散点依旧存在。
- **不是 WebP 有损压缩。** 同一输入分别导出 PNG（不重编码）、webp lossless、webp q100、webp q90，四者的 `getbbox()` 都是整幅画布。

补充说明：用纯白背景 + 硬边黑色圆形的合成图做测试时，isnet-anime 对非二次元输入直接给出反向 mask（角落 alpha=164、圆心 alpha=0），该合成用例对本缺陷不构成有效证据，不要据此判断模型行为。

## 根因判断

`bgremove` 的 rembg `isnet-anime` mask 不是二值的：它在背景上留下一层极低 alpha 的稀疏尾部（画面内 alpha 1-8 约 0.7-0.9%），并恰好在固定位置的边框像素上留下 alpha=1。

`qa_run` 的 `_review_job_asset` 用 `alpha.getbbox()` 判断透明边界，其语义是「任何非零 alpha 即前景」，于是单个 alpha=1 的边框像素就足以让整张素材被判贴边。`core.process_image` 只做 rembg 推理和缩放，不做任何 alpha 归一化，因此每一步都是必然结果，与素材内容无关。

`docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md` 已把「normalize 策略」列为 bgremove 阶段应写回的 job 状态，但 `bgremove/core.py` 当前没有任何 normalize 实现；文档意图与实现存在缺口。

## 修复候选（需在开工时选定）

1. **QA 侧改用显式阈值。** `transparent_bounds` 与 `touch_edge` 判定改用 `alpha > T` 而非 `alpha != 0`。优点是不改素材字节；风险是同时放松了对真实贴边的检测，T 需要选得足够保守（正常抗锯齿边缘像素 alpha 通常远高于 8，真实贴边在阈值下依然会触边）。
2. **bgremove 侧补齐 alpha 归一化。** 导出最终素材时把 `alpha <= T` 归零，并把 normalize 策略写回 job 状态（对齐既有文档意图）。优点是从素材事实层面消除不可见像素，同时改善压缩率；风险是改变 final 字节，需要确认 asset store 与 runtime 不依赖「保留近零 alpha」。
3. **两者都做。** bgremove 负责素材事实，QA 阈值负责判定契约。倾向于这一项，但需在实现时确认两者阈值一致且可配置。

## 验收标准

- `zpet-hatch bgremove` → `zpet-hatch qa` 的默认链路在正常素材上得到 `status=pass`，不再需要外部后处理脚本。
- 新增回归用例：mask 在背景上带低 alpha 稀疏尾部（含边框 alpha=1 像素）时判定为不触边。
- 新增回归用例：真实贴边素材（前景像素在画布边界、alpha 接近 255）仍被判为 `transparent_bounds_touch_edge`，确认阈值不会放过真阳性。
- 若采用方案 2 或 3，需在 `jobs.json` 中可见 normalize 策略，并覆盖素材字节确实被归一化的用例。
- `npm test`、`npm run docs:check`、`npm run check:submodules` 通过；改动落在 `tools/z-pet-tool` 子模块时按子模块交付流程单独提交并推送，再更新父仓库指针。

## 非目标

- 不改 rembg 模型或阈值参数本身。
- 不改 hatch 的 slot profile、QA 其余检查项（格式、尺寸上限、全透明 / 全不透明、raw / transparent / final 追溯）。
- 不把本缺陷扩大成 hatch pipeline 的通用重构。

## 当前绕过方式

2026-09-21 的乌尔比安套组在 `bgremove` 与 `qa` 之间加了一步外部 alpha 归一化（阈值 8 归零），随后 `qa status=pass assets=18/18 required=17/17`，`package` 正常产出 `.zpet` 并已用主仓库归档解析器验证可解析。绕过脚本为 run 目录外的一次性 helper（`normalize_alpha.py`），未进入仓库，属于本任务要消除的临时手段。

## 证据位置

- run 目录：`/Users/qzq/Desktop/z-pet-乌尔比安/hatch-run`（含 `qa/asset-review.json`、`qa/run-summary.json`、`qa/contact-sheet.png`）。属本机临时证据，不入 Git；上表中的数值与复现命令足以在任意 run 上重放。
- 取证使用的未归一化 rembg 输出与合成图位于 `/tmp/zpet-repro`，为临时文件。

## 收尾记录（2026-09-26）

采用修复候选 3（两侧都做）：

- **bgremove 归一化**：`core.render_output_bytes` 新增可选 `alpha_threshold`，在缩放之后把 `alpha <= 阈值` 归零；hatch `bgremove` 默认阈值 8（`core.DEFAULT_ALPHA_THRESHOLD`），并把实际 normalize 策略（`target_max` / `format` / `alpha_threshold`）写回 `jobs.json`。通用 `zpet-bgremove` CLI 不传阈值，字节行为不变。
- **QA 阈值判定**：`_review_job_asset` 的 transparent bounds 改为 `alpha > 阈值` 的像素 bbox（替换 `alpha.getbbox()`），阈值与 bgremove 共用同一默认值和 `--alpha-threshold` CLI 参数，`asset-review.json` 记录本次阈值。QA 其余检查项不变。

### 验收证据

- 子模块 `uv run pytest`：54 通过，新增回归用例覆盖四条验收线——低 alpha 尾部（含边框 alpha=1）不再误判（`test_qa_run_treats_low_alpha_tail_as_transparent`）、真实贴边高 alpha 前景仍被拦截（`test_qa_run_flags_solid_foreground_touching_edge`）、阈值可配置（`test_qa_run_alpha_threshold_is_configurable`）、导出 final 字节确实归一化且 `jobs.json` 可见 normalize 策略（`test_bgremove_run_normalizes_final_alpha_and_records_strategy`、`test_process_image_zeroes_low_alpha_tail`）。
- 端到端重放：以 1152×1536 画布、固定边框 alpha=1 杂散点与画面内 alpha 1-8 尾部的合成 rembg 输出走默认 `prepare -> bgremove -> qa -> package` 链路，得到 `qa status=pass assets=18/18 required=17/17`、final 字节 alpha 1-8 计数为 0、package 正常产出 `.zpet`（18 assets）。临时脚本位于 `/tmp/zp0065-e2e`，不入库。
- 子模块提交：`tools/z-pet-tool` master `4c8bd96`（已推送）。
- 主仓库验证：`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过（见任务提交说明）。
- 2026-09-21 乌尔比安套组使用的外部 `normalize_alpha.py` 绕过脚本随本任务作废；后续套组直接走默认链路。
