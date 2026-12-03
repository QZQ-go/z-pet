# 受管 Python 最小分发试验（ZP-2026-0158 切片 A 前置）

> 日期：2026-11-02
> 环境：macOS arm64 与 Windows x64。
> 性质：独立分发的最小验证记录，不是产品预检，也不代表任何分发方案已被采用。
> 关联：[ZP-2026-0158](../../tasks/done/ZP-2026-0158-skill-execution-and-pet-authoring.md) 运行环境取舍一节要求先做双平台试验再固定组件方案。

## 目的

验证「固定版本的受管 Python + 基础作者依赖」能否以独立目录分发，并执行一个读取图片、生成文件的作者脚本，覆盖任务要求的观察点：实际所需库、中文/空格路径、进程回收、离线重跑、安装体积、耗时、许可与下载失败行为。

## 材料（双平台同一 PBS 版本）

python-build-standalone（PBS）`20261026` 发布的 CPython `3.12.16`（落在 z-pet-tool 声明区间 `>=3.11,<3.14`）：

| 平台 | 包 | 下载 | sha256 | 解压后 | +Pillow 后 |
| --- | --- | --- | --- | --- | --- |
| macOS arm64 | `cpython-3.12.16+20261026-aarch64-apple-darwin-install_only_stripped.tar.gz` | 25.0 MB / 1.7 s（直连 GitHub） | `353d5f1b4fd2715e7053f12f068435d5bbad16b91e057006b5d01e0925709a7e` | 66 MB | 88 MB（Pillow 13.0.0，1.2 s） |
| Windows x64 | `cpython-3.12.16+20261026-x86_64-pc-windows-msvc-install_only.tar.gz` | 47.1 MB / 6.3 s | `590dfcbe3a34c07301e6332e13e2188b98655cd072b08afa45a7998dc4c22bc5` | 143 MB | 158 MB（Pillow 13.0.0，9.4 s） |

两个平台解压后 `python --version` 均为 `Python 3.12.16`，自带 pip 26.2.2，无需 bootstrap；Windows 版体积更大来自随附运行时 DLL，属预期。

## 作者脚本验证

脚本行为等价于最小作者步骤：打开一张 PNG → 缩放 → 写出产物 PNG + JSON 报告。目录与文件名含中文与空格（`工程 目录/参考 图.png`、`输出 结果/产物 缩图.png`）。

| 观察点 | macOS arm64 | Windows x64 |
| --- | --- | --- |
| 中文/空格路径读写 | 成功 | 成功（含 PowerShell 5.1 经 SSH 传参） |
| 首次执行耗时 | ~29 ms | ~83 ms |
| 二次执行（无网络需求） | ~31 ms，产物可重复生成 | ~77 ms，同 |
| 进程回收 | 父进程 kill 后 wait 收割（-9） | `Stop-Process` 强杀后 `WaitForExit` 收割（ExitCode -1） |
| 下载失败行为 | 坏 index 安装未缓存包：非零退出 + `No matching distribution found`（含重试约 8 s）；已满足依赖直接跳过 | 同样非零退出（exit 1）+ 明确错误 |

## 许可

- PBS 按 PEP 714 归档发布，CPython 本体 PSF License；PBS 自身 MIT。
- Pillow 13.0.0 的 wheel metadata 声明 MIT-CMU；wheel 内完整 `LICENSE` 还保留其二进制依赖的各自许可文本。较早的项目概览曾使用 HPND/MIT-CMU 表述，本次按实际锁定 wheel 的元数据和文本记录。
- 随包分发需在发行物中保留上述许可文本；本试验未修改任何许可文件。
- 2026-11-30 的分发校核补齐了 `install_only` 归档省略的上游声明，按完整归档的组件清单采集两平台适用文本。[受管 Python 许可来源](../../../ops/authoring/python-licenses/README.md)

## 结论与限制

- 双平台上「固定版本 PBS + 单一基础依赖」的最小分发可行：体积 macOS ~88 MB / Windows ~158 MB（含 Pillow），脚本执行对中文/空格路径与进程回收无额外风险；离线重跑成立（依赖安装完成后不再需要网络）；下载失败以非零退出和明确错误呈现，可被宿主如实转述。
- 本记录验证的是「独立目录分发」这一最小形态；随 Tauri bundle 打包、签名/公证、首启下载（而非随包）策略、rembg 可选 extra 拆分与 wheel 可用性矩阵仍属切片 B/C 的组件方案决策，本试验不预设结论，具体分发方式仍待维护者确认。
- 临时产物位于两机 `%TEMP%/zpet-python-trial`（macOS 侧 `/tmp/zpet-python-trial`），均已清理或随临时目录回收；本报告保留版本、哈希与复现命令，不依赖临时目录长期存在。
