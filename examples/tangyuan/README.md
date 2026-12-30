# 汤圆离线样例

`draw.py` 程序绘制原创角色、立绘和透明动作帧。三段动作均为无声，画布为 384 × 448，每秒 24 帧，共 96 帧。

| 构包配置 | 输出 | 内容 |
| --- | --- | --- |
| `authoring.json` | `汤圆-v1.0.0.zpet` | v4，打哈欠静息衔接与拆星星礼物翻牌演出 |
| `heart.json` | `心形礼物-v1.1.0.zpet` | v4，沿用打哈欠、三张立绘与点击路由，替换礼物片 |
| `still.json` | `汤圆-静图-v0.9.0.zpet` | v3，保留三张立绘和动作路由 |

## 快速路径

将这份源工程复制到一个新目录。准备支持 v4 的 Z-Pet 源码与其 npm 依赖、Node.js 22.19+（22.x）或 24.x、Python 3.13.5、Cairo 和 `requirements.txt` 所列的 Python 依赖。macOS 可用 `brew install cairo` 安装 Cairo。完全断网时，用已备好的 Python wheel 安装依赖，例如 `pip install --no-index --find-links /path/to/wheels -r requirements.txt`。依赖就绪后，绘制、分页、组装和校验均在本地运行。

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

以下命令从源工程副本执行。将 `ZPET_SOURCE` 设为 Z-Pet 源码目录的绝对路径。

```sh
ZPET_SOURCE=/path/to/z-pet
PYTHON="$PWD/.venv/bin/python"
# Homebrew 安装的 Cairo 无法被 Python 自动发现时使用：
# export CAIRO_LIBRARY="$(brew --prefix cairo)/lib/libcairo.2.dylib"

"$PYTHON" draw.py --sheets
mkdir exports
PYTHONPATH="$ZPET_SOURCE/ops/authoring/vendor/zpet-tool-v2" \
  "$PYTHON" -B - "$ZPET_SOURCE/ops/zpet-canonical-validate.mjs" <<'PY'
from pathlib import Path
import sys

from bgremove.zpet_v2 import AssembleOptions, assemble_run

for config, name in (
    ("authoring.json", "汤圆-v1.0.0.zpet"),
    ("heart.json", "心形礼物-v1.1.0.zpet"),
    ("still.json", "汤圆-静图-v0.9.0.zpet"),
):
    result = assemble_run(AssembleOptions(
        config_path=Path(config),
        output=Path("exports") / name,
        canonical_validator=Path(sys.argv[1]),
    ))
    print(result.output.name, result.report["canonicalValidation"]["status"])
PY
shasum -a 256 -c SHA256SUMS
```

`draw.py` 生成三组编号帧、三张立绘、`proof.jpg` 和 `bounds.json`。静息立绘取自打哈欠第 0 帧，另外两张分别取自打哈欠和星星礼物的第 48 帧。`--sheets` 为每段动作生成 16 张无损 WebP 分页，以 3 列 × 2 行逐行排列，并写入 `clip.json`。三段共用静息图的中心、脚底和缩放。

组装器会用 Z-Pet 的 canonical validator 校验成品。三个 `exports/*.report.json` 的 `canonicalValidation.status` 均应为 `passed`。`SHA256SUMS` 覆盖 48 张分页和三个导出包。字节复现已在 macOS arm64、Python 3.13.5、Cairo 1.18.4、Pillow 12.2.0、libwebp 1.6.0 和 Node.js 24.21.0 上验证。渲染库和编码器的版本变化可能改变摘要。构包报告包含本机路径，公开分享前请移除这些路径。

在 Windows 上核对收到的 Mac 成品时，可直接使用 `SHA256SUMS`。跨平台重新构包时，ZIP 中央目录会记录创建系统，重新绘制也可能出现细微色差。复核时可先比对解压后的清单、立绘和分页，再核对解码后的像素和点击轮廓。[Windows 复建实测](../../docs/material/reports/portable-clip-windows-2026-12-30.md#离线构包与工程检查)

## 正式制作路径

改动作画布、帧数或静息图时，使用维护者提供的 `z-pet-tool` 做通用裁切、对齐、分页和报告。原样例使用 0.3.5 的提交 `6549ea0362d5876bc2021895d1f00616f801a7b8`。先运行 `"$PYTHON" draw.py` 生成编号帧，再在新目录用同一组对齐参数生成分页，随后执行上面的组装命令。

```sh
BUILD=/path/to/z-pet-tool/tools/build_xiaoz_motion.py
"$PYTHON" "$BUILD" yawn sheets/yawn --kind idle --idle idle.webp \
  --alignment 196.5 424 1.0310701956271577 --representative 48 --lossless
"$PYTHON" "$BUILD" gift sheets/gift --kind flip \
  --alignment 196.5 424 1.0310701956271577 --representative 48 --lossless
"$PYTHON" "$BUILD" heart sheets/heart --kind flip \
  --alignment 196.5 424 1.0310701956271577 --representative 48 --lossless
```

换静息图后，按新图重测对齐并重建静息衔接。此工具的分页脚本由维护者单独提供。

## 许可与范围

本工程代码和说明适用 Z-Pet 仓库根目录 `LICENSE` 中的 MIT 条款，源工程 ZIP 附有该条款。Z-Pet 内的组装组件按 `ops/authoring/zpet-tool-v2.lock.json` 列出的四个文件授权。汤圆角色形象及程序生成的美术输出未另行声明对外授权。
