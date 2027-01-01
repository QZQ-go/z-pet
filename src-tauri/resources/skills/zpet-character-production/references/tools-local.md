# 本地作者 Agent 适配

用于拥有授权作者工作区和实际本地执行能力的 Agent。路径、安装位置、provider 与凭据由当前环境提供；先确认工具存在并读取其当前帮助，不假定公共 skill 所在目录就是工具仓库。只读检查不需要启动服务或调用生成。

## 图像工具与工程

根据 [画风方法](art-style-routes.md) 选择实际支持所需模型、参考图数量/顺序和 prompt 的图像工具。按 [工程结构](project-structure.md) 保留本轮原图、候选和处理结果，选定图片放到当前成品入口，导出包保留版本。已有图片续作可以直接从检查、处理和配置开始。

`z-pet-tool` 的独立命令不要求全部流程通过 Hatch。下表是执行索引，工具源码和依赖仍由工具箱提供，不打包进 skill。当前公共 app 组件锁定 assembler 0.3.1（上游 `77b44f8`）；调用前核对已定位环境的 README/帮助与版本；公共正文不指定某个人的服务、账户或机器。

| 当前任务 | 已有入口与输入/输出 | 关键边界 |
| --- | --- | --- |
| 批量生成原图 | `zpet-generate`：prompt 文件、角色参考图目录 → raw PNG 与生成记录；支持 `--dry-run`、`--resume`、模型/比例/尺寸参数 | 使用该 CLI 现有 HTTP API 与 prompt 契约；角色目录当前只识别 `.jpg`，不是任意 provider 或有序多参考图接口；没有 `--style-route` 编译入口 |
| 单图或目录移除背景 | `bgremove INPUT --output DIR`；目录可加 `--recursive`；支持 PNG/WebP、`--target-max`、`--quality`、`--lossless` | 始终走 rembg，没有 `--background-mode`；输出目标是目录 |
| 固定规格批量导出 | `bgremove-pet-export INPUT_DIR` → 同级 `INPUT_DIR-素材导出` | 仅接受一个目录；固定递归 rembg、WebP、最长边 2048、quality 90、空文件名后缀；需要不同规格时用上面的独立命令 |
| 普通图片色键抠图 | Python `bgremove.chroma.process_image_chroma(Path)` → PIL RGBA 图片 | 无独立 chroma CLI；先核对纯色背景与角色颜色，不能给普通 `bgremove` 发明色键参数 |
| 已透明图片只缩放/编码 | Python `bgremove.core.render_image(image, output_format=..., target_max=..., quality=..., lossless=...)` → bytes | 不再次执行 rembg；保存返回字节才产生文件；保持 alpha，按需选择无损导出 |
| 已透明图片对齐套组画布 | `zpet normalize INPUT --output DIR`：按 alpha 外接框缩放到主体高度占比、水平居中、留固定上边距；支持 `--target`、`--height-ratio`、`--top-margin`、`--alpha-threshold`、`--format`、`--suffix`、`--recursive` | 只归一化，不抠图、不改画风；输入必须已经透明，带背景的图会把背景算进主体范围 |
| 按动作计划生成 | `zpet-hatch` 的分阶段命令，见下一节 | 已有 Hatch run 的背景处理另支持 `--background-mode auto\|chroma\|rembg`；不等于普通图片命令也支持 |
| 当前包作者工具 | `zpet assemble` / `validate`，见下节 | 纯图输出 manifest v3，含片输出 v4；合法性一律交给 canonical 校验适配，不在 Python 重复判定 |
| 工具就绪检查 | `zpet doctor [--canonical-validator PATH] [--json]` | 报告 Python/Pillow/node/适配与 rembg（可选 extra）；只读探测，不安装依赖 |
| GPT 生图去鳞纹（个人可选） | `gpt-anime-denoise` 一类第三方工具：单图或目录 → 同尺寸 PNG，默认 `esrgan60_l0`（Real-ESRGAN anime 6B 缩 60% 后回到原尺寸，再 L0 0.001） | 只清纹理，不修构图、身份或动作；细发丝合并、虹膜层次与柔和渐变有代价，按原尺寸逐张验收；工具、模型缓存与 venv 由个人环境提供，不随 skill 分发 |

在工具箱环境中，按本轮需要选择命令；以下路径均为待替换示例，不是一套必须依次执行的流水线：

```bash
uv run zpet-generate --characters-dir "/path/to/references" --prompt-file "/path/to/prompts.md" --output-root "/path/to/raw" --dry-run
uv run bgremove "/path/to/source" --output "/path/to/processed" --recursive --format webp --target-max 2048 --lossless
uv run bgremove-pet-export "/path/to/source"
```

普通文件的色键与透明导出可在工具箱 Python 环境中组合现有函数，无需创建 Hatch run。先确认输入适合色键，并选择独立输出路径：

```python
from pathlib import Path
from bgremove.chroma import process_image_chroma
from bgremove.core import render_image

image = process_image_chroma(Path("/path/to/source.png"))
payload = render_image(image, output_format="webp", target_max=2048, quality=90, lossless=True)
Path("/path/to/processed.webp").write_bytes(payload)
```

如果输入已经透明，用 Pillow 打开已有图片后直接调用 `render_image`，不要再色键或 rembg。技术处理之后仍按所选画风检查透明边缘、颜色和缩小后的观感。

## 使用固定 Hatch 产线

Hatch 从单张参考图按 [动作计划](action-plan.md) 建立素材 jobs。默认 `neutral-minimal` 只要求 idle；明确需要旧 18 槽人形 preset 时才选 `--profile xiaoz-human`。在已定位的工具仓库/环境中，可按当前帮助使用以下阶段命令（替换示例路径，不照搬示例人物或目录）：

```bash
uv run zpet-hatch prepare --pet-name "角色名" --reference "/path/to/reference.png" --output-dir "/path/to/run" --action-plan "/path/to/action-plan.json" --interaction-profile "/path/to/interaction-profile.json" --package-version 0.1.0
uv run zpet-hatch generate --run-dir "/path/to/run" --resume
uv run zpet-hatch bgremove --run-dir "/path/to/run" --resume
uv run zpet-hatch qa --run-dir "/path/to/run"
uv run zpet-hatch package --run-dir "/path/to/run" --output "/path/to/run/package-candidate.zpet" --canonical-validator "/path/to/z-pet/dist-authoring/zpet-canonical-validate.mjs"
uv run zpet-hatch status --run-dir "/path/to/run" --package-output "/path/to/run/package-candidate.zpet" --json
```

`prepare` 不调用生图。确认它生成的任务、实际 prompt 和 profile 能表达已选方案，再执行消耗资源的步骤。动作计划每个 material 可直接写具体 `prompt`；省略时必须能从 prompt bundle 的 `promptTitle` 解析。`--style` 仅保存风格说明，不是画风母版编译器。路线要求的输入超出执行器能力时换用支持的图像路径，不能仅靠参数名保证复现。

动作计划决定 jobs / prompt / required 集合，interaction profile 选择路由。包阶段重跑技术 QA；再审阅 contact sheet、`asset-review.json`、`slot-coverage.json`、`run-summary.json` 和 `interaction-profile.json`，将计划逐组对应到 prompt、final 素材与包内路由。保留失败 run，从实际错误阶段恢复；不要凭图已输出就跳过引用与语义检查。

## 纯图 v3 和含短片 v4 的构包与校验

“已有透明图和可选短片 → 可安装桌宠包”的受支持入口是 `zpet assemble`：作者提供 `zpet-authoring-config` v1 JSON，必填 `metadata.name/version`；可用 `images` 模式按图片键推导组，也可用 `assets` + 显式 `actionGroups` / `actionRoutes` 指定稳定组 ID、组显示字段、行为、素材池和路由。显式组恰有一个 idle，组素材引用必须覆盖全部声明 assets；`interaction.freeActivity` 以组 ID 选择调度池，空数组关闭调度池。`idleMotionStyle` 省略或设为 `vertical` 时使用上下呼吸，显式写 `sway` 才使用呼吸轻摆（包内省略该字段）。可选 persona / lore / avatar；不需要手写 manifest，也不依赖本地生成服务。Hatch 的 `actionPlan` 只负责生成阶段，不能直接作为 authoring-config。输出文件名带 `-v<版本>` 时必须与包内版本一致；默认拒绝覆盖，写包原子，旁边产出 `zpet-assemble-report` v1（sha256、素材映射、组/路由计数、canonical 判定）。

```bash
uv run zpet assemble --config "/path/to/工程/pet.json" --output "/path/to/工程/exports/角色名-v0.1.0.zpet" --canonical-validator "/path/to/z-pet/dist-authoring/zpet-canonical-validate.mjs"
```

需要短片时使用 z-pet-tool 0.3.5 和支持 v4 的校验器。将原片处理为从 `000.webp` 起连续编号、每秒 24 帧的透明序列。用 `python tools/build_xiaoz_motion.py frames sheets/yawn --kind idle --idle idle.webp --representative 48` 制作静息衔接，翻牌演出用 `--kind flip`，允许首尾姿势不同。整段沿用同一画布和脚底位置，核对静息图与首尾相邻帧、人物比例、颜色和画幅边缘。代表图可选动作最清楚的中间帧。

在工程的作者配置中以 `"clips":{"yawn":"sheets/yawn/clip.json"}` 引用工具输出。在显式自由活动组的 `visual.materials[]` 内保留静图 `assetId` 并加 `"clipRef":{"id":"yawn","enabled":true}`。也可内联整段描述并用相对工程文件的路径列出 `pages`。绑定随素材 ID 保存，停用也要保留所引用的分页。手写包清单时 `suite.clips` 的 `pages` 用包内资源 ID，不写作者路径。构包后检查报告中的页数、有效帧数、解码量、轮廓预算与静息匹配，实际导入后分别试演视频和静图。

canonical 校验适配在 Z-Pet 主仓库构建：`npm run build:authoring` 产出自包含的 `dist-authoring/zpet-canonical-validate.mjs`（只需 node 运行时，结果契约 `contracts/zpet-canonical-validation.v1.json`）；开发环境也可直接 `node ops/zpet-canonical-validate.mjs <包路径>`。适配的 `ok` 是唯一合法性判定（与应用导入同一 parser），`issue` 只是被拒原因分类。适配路径可用 `ZPET_CANONICAL_VALIDATOR` 固定，node 解释器用 `ZPET_NODE` 覆盖。`zpet validate` 对当前包走该适配；assemble 校验失败删除产物，报告保留。Hatch 也要求 canonical 适配；`--no-canonical-validation` 只能导出未验收候选。

有 Z-Pet 开发仓库和所需依赖时，`ops/load-zpet-import-api.mjs` 仍导出公开 parser（`parsePetSuitePackageArchive` 等）供作者脚本复用；运行脚本时加载该模块而不是复制 schema。诊断函数只在 parser 拒绝后定位原因，不是成功判定器。

已有专用路径有各自边界：

- `ops/zpet-to-directory.mjs` 把已有包展开成可继续编辑的作者目录；旧输入会先转换。`npm run ops:zpet-to-directory -- "/path/to/Pet.zpet" --output "/path/to/authoring" --dry-run` 只预览，去掉 `--dry-run` 才写入；`--force` 才覆盖已有目录。含片包在展开前检查 WebP 分页和逐帧透明度。展开本身不能替代导入与试演，也不会自动补齐整个创作工程。
- `ops/build-lore-zpet.mjs` 通过 canonical factory 创建带 lore 的 **system 素材**包；它不是任意外部图片与完整 persona 的通用构包器。
- `ops/convert-legacy-zpet.mjs` 用于确认为旧 v1/v2 的输入，输出 v3 和迁移报告；`--dry-run` 只读检查。保留原包、查看 warnings，再对新包验证。它不升级在用安装数据；数据迁移按项目备份和一次性升级规则处理。
- `ops/check-zpet-package.mjs` 是对真实包做独立期望断言的验收工具（canonical 解析 + 期望 JSON 子集匹配），适合在交付前核对身份/版本/计数/persona 存在性；它不是构包器。

assemble 覆盖“配置驱动的受支持装配”，包括显式组身份、多素材池、已支持模板和行为路由；它不生成 prompt 或图片。研究 sidecar 直接入包或新增运行时模板执行器仍不属于该能力，不能用临时未校验 JSON 冒充成品。

只有安装入口而没有本地 parser 时，不为了“验证”擅自安装；可交付待验证包并说明缺项，或使用宿主已有只读 inspect/preview。包审阅仍包括 [图片、行为与上下文](pet-structure.md) 三部分。

## 用户请求安装时

有运行中的应用和项目现有 ops 工具时，使用 app-owned 在线 job。以下命令在已定位的 Z-Pet 仓库执行：

```bash
npm run ops:install-zpet -- instances --json
npm run ops:install-zpet -- install "/path/to/Pet-v0.1.0.zpet" --instance <instance-id> --wait --json
npm run ops:install-zpet -- status <operation-id> --instance <instance-id> --json
```

按返回 identifier/instance id 选定用户目标，不只看进程名；多个目标无法判断时才询问。`committed` 才是完成，`pending` 保留 operation id 查询，重试沿用同一 operation id。安装新套组不会切宠，也不需要为了导入停掉日常应用。CLI 只投递包，canonical state、asset index 和成功回执由应用写入。

`ops/import-zpet.mjs` 离线 importer 是应用无法运行、停机恢复或隔离测试的专用运维路径，不是正常制作安装的替代品；遇到这种明确任务再读取本机对应运维文档。不得由制作 skill 直接改 app 私有状态或凭据。切宠若被请求，走现有宿主支持的激活流程。
