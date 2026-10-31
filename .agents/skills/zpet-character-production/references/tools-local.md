# 本地作者 Agent 适配

用于拥有授权作者工作区和实际本地执行能力的 Agent。路径、安装位置、provider 与凭据由当前环境提供；先确认工具存在并读取其当前帮助，不假定公共 skill 所在目录就是工具仓库。只读检查不需要启动服务或调用生成。

## 图像工具与工程

根据 [画风方法](art-style-routes.md) 选择实际支持所需模型、参考图数量/顺序和 prompt 的图像工具。按 [工程结构](project-structure.md) 保留本轮原图、候选和处理结果，选定图片放到当前成品入口，导出包保留版本。已有图片续作可以直接从检查、处理和配置开始。

`z-pet-tool` 的独立命令不要求全部流程通过 Hatch。下表是执行索引，工具源码和依赖仍由工具箱提供，不打包进 skill。调用前核对已定位环境的 README/帮助与版本；公共正文不指定某个人的服务、账户或机器。

| 当前任务 | 已有入口与输入/输出 | 关键边界 |
| --- | --- | --- |
| 批量生成原图 | `zpet-generate`：prompt 文件、角色参考图目录 → raw PNG 与生成记录；支持 `--dry-run`、`--resume`、模型/比例/尺寸参数 | 使用该 CLI 现有 HTTP API 与 prompt 契约；角色目录当前只识别 `.jpg`，不是任意 provider 或有序多参考图接口；没有 `--style-route` 编译入口 |
| 单图或目录移除背景 | `bgremove INPUT --output DIR`；目录可加 `--recursive`；支持 PNG/WebP、`--target-max`、`--quality`、`--lossless` | 始终走 rembg，没有 `--background-mode`；输出目标是目录 |
| 固定规格批量导出 | `bgremove-pet-export INPUT_DIR` → 同级 `INPUT_DIR-素材导出` | 仅接受一个目录；固定递归 rembg、WebP、最长边 2048、quality 90、空文件名后缀；需要不同规格时用上面的独立命令 |
| 普通图片色键抠图 | Python `bgremove.chroma.process_image_chroma(Path)` → PIL RGBA 图片 | 无独立 chroma CLI；先核对纯色背景与角色颜色，不能给普通 `bgremove` 发明色键参数 |
| 已透明图片只缩放/编码 | Python `bgremove.core.render_image(image, output_format=..., target_max=..., quality=..., lossless=...)` → bytes | 不再次执行 rembg；保存返回字节才产生文件；保持 alpha，按需选择无损导出 |
| 整条固定产线 | `zpet-hatch` 的分阶段命令，见下一节 | 已有 Hatch run 的背景处理另支持 `--background-mode auto\|chroma\|rembg`；不等于普通图片命令也支持 |
| 旧包作者工具 | `zpet package/validate/preview/convert-legacy` | 当前仍是 v1，不能用于 v2 构包或末端校验 |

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

Hatch 当前从单张参考图运行固定 `single-image-suite`。在已定位的工具仓库/环境中，可按当前帮助使用以下阶段命令（替换示例路径，不照搬示例人物或目录）：

```bash
uv run zpet-hatch prepare --pet-name "角色名" --reference "/path/to/reference.png" --output-dir "/path/to/run" --interaction-profile "/path/to/interaction-profile.json"
uv run zpet-hatch generate --run-dir "/path/to/run" --resume
uv run zpet-hatch bgremove --run-dir "/path/to/run" --resume
uv run zpet-hatch qa --run-dir "/path/to/run"
uv run zpet-hatch package --run-dir "/path/to/run" --output "/path/to/run/package-candidate.zpet"
uv run zpet-hatch status --run-dir "/path/to/run" --package-output "/path/to/run/package-candidate.zpet" --json
```

`prepare` 不调用生图。确认它生成的任务、实际 prompt 和 profile 能表达已选方案，再执行消耗资源的步骤。`--style` 仅保存风格说明；本地 `prepare` 虽有 `--prompt-file`、`--model` 等参数，prompt bundle 仍须满足固定标题/槽位契约，不是任意画风母版的通用编译器。路线要求的输入超出执行器能力时换用支持的图像路径，不能仅靠参数名保证复现。

profile 只改变 routes，不改变 17 个 required active 与 1 个 optional gallery 槽位。包阶段重跑技术 QA；再审阅 contact sheet、`asset-review.json`、`slot-coverage.json`、`run-summary.json` 和 `interaction-profile.json`。保留失败 run，从实际错误阶段恢复；不要凭图已输出就跳过引用与语义检查。

## v2 构包与校验

当前 Hatch package 已输出 v2，但当前 builder 的 `metadata.version` 仍为空，CLI 没有版本参数；上述示例因此输出候选包，不冒充版本交付。进入工程 `exports` 前通过实际作者构包/编辑路径写入所选版本，重新校验并使用一致文件名；仅重命名文件不会补齐包内版本，缺少该能力时如实保留候选状态。独立 `zpet` CLI 的 `package/validate/preview` 仍是 v1，不能用作 v2 成品校验器，也无需将 Hatch 当前输出再进行 legacy 转换。

有 Z-Pet 开发仓库和所需依赖时，可复用现有公开 parser：`ops/load-zpet-import-api.mjs` 导出 `parsePetSuitePackageArchive` 和 `diagnosePetSuitePackageManifest`；前者只读取并校验包，返回 bundle 或 null，不安装。运行作者脚本时加载该模块而不是复制一份 schema。只有 parser 拒绝后才用诊断函数定位原因；诊断函数不是成功判定器，即使没有专门失败分支也可能返回 `invalid-manifest`。最终结果仍以真实 parser 为准。

已有专用路径有各自边界：

- `ops/zpet-to-directory.mjs` 把已有包展开成可继续编辑的作者目录；v1 输入会先转换。`npm run ops:zpet-to-directory -- "/path/to/Pet.zpet" --output "/path/to/authoring" --dry-run` 只预览，去掉 `--dry-run` 才写入；`--force` 才覆盖已有目录。它只做展开与基本结构检查，不能替代真实 v2 parser，也不会自动补齐整个创作工程。
- `ops/build-lore-zpet.mjs` 通过 canonical factory 创建带 lore 的 **system 素材**包；它不是任意外部图片与完整 persona 的通用构包器。
- `ops/convert-legacy-zpet.mjs` 用于确认为 legacy v1 的输入，输出 v2 和迁移报告；转换不能证明角色语义正确。保留原包、查看 warnings，再对新包验证。
- 当前还没有可承诺通吃任意外部图、自由动作和研究上下文的完整 v2 一键装配器。已有作者工程或 v2 模板可以沿当前契约修改并用 parser 验证；执行器缺失的能力必须明确，不能用临时未校验 JSON 冒充成品。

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
