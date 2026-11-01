# 受管 Python 最小分发试验（ZP-2026-0158 切片 A 前置）

> 日期：2026-11-02
> 环境：macOS arm64（mymac，本机直接联网，未使用代理）
> 性质：独立分发的最小验证记录，不是产品预检，也不代表任何分发方案已被采用。
> 关联：[ZP-2026-0158](../../tasks/doing/ZP-2026-0158-skill-execution-and-pet-authoring.md) 运行环境取舍一节要求先做双平台试验再固定组件方案。

## 目的

验证「固定版本的受管 Python + 基础作者依赖」能否以独立目录分发，并执行一个读取图片、生成文件的作者脚本，覆盖任务要求的观察点：实际所需库、中文/空格路径、进程回收、离线重跑、安装体积、耗时、许可与下载失败行为。

## 材料

- python-build-standalone（PBS）`20261026` 发布，`cpython-3.12.16+20261026-aarch64-apple-darwin-install_only_stripped.tar.gz`
  - 版本落在 z-pet-tool 声明区间 `>=3.11,<3.14`；未盲选最新 3.13/3.14。
  - 下载 25,035,343 B（约 25.0 MB），直连 GitHub 1.7 s。
  - sha256 `353d5f1b4fd2715e7053f12f068435d5bbad16b91e057006b5d01e0925709a7e`。
- 解压后 `python/` 目录 66 MB；`bin/python3 --version` 为 `Python 3.12.16`，自带 pip 26.2.2，无需 bootstrap。
- 依赖：`pip install --no-cache-dir pillow` 装入 Pillow 13.0.0（4.9 MB wheel），1.2 s；装后总占用 88 MB。

## 作者脚本验证

脚本行为等价于最小作者步骤：打开一张 PNG → 缩放 → 写出产物 PNG + JSON 报告。目录与文件名含中文与空格（`工程 目录/参考 图.png`、`输出 结果/产物 缩图.png`）。

| 观察点 | 结果 |
| --- | --- |
| 中文/空格路径读写 | 成功，无编码问题（UTF-8 参数与 `pathlib` 处理正常） |
| 首次执行耗时 | ~29 ms（不含解释器启动外的任何下载） |
| 二次执行（无网络需求） | ~31 ms，产物可重复生成；脚本本身不发起网络请求 |
| 进程回收 | 父进程 kill 子进程后 wait 收割返回 -9，无残留 |
| 下载失败行为 | `--index-url https://0.0.0.0/simple/` 安装未缓存包：非零退出 + 明确错误（`No matching distribution found`），含重试约 8 s；已满足依赖则直接跳过安装 |

## 许可

- PBS 按 PEP 714 归档发布，CPython 本体 PSF License；PBS 自身 MIT。
- Pillow 为 HPND/MIT-CMU 双许可（Pillow 项目仓库声明）。
- 随包分发需在发行物中保留上述许可文本；本试验未修改任何许可文件。

## 结论与限制

- macOS arm64 上「固定版本 PBS + 单一基础依赖」的最小分发可行：体积约 88 MB（含 Pillow），脚本执行对路径与回收无额外风险；离线重跑成立（依赖安装完成后不再需要网络）。
- 本记录只覆盖 macOS arm64；任务要求的 Windows x64（exe 安装形态、PATH/权限差异、`.exe` 后缀解析）尚未执行，等价步骤已具备（PBS 同版本提供 `x86_64-pc-windows-msvc` 安装包），在 QZQ-BRO 上补测后更新本报告。
- 未验证：随 Tauri bundle 的正式打包方式、签名/公证影响、首启下载（而非随包）策略、rembg 可选 extra 拆分与 wheel 可用性矩阵。这些属于切片 B/C 的组件方案决策，本试验不预设结论。
- 临时产物位于 `/tmp/zpet-python-trial/`（本机，重启即失）；本报告保留复现命令与哈希，不依赖临时目录长期存在。
