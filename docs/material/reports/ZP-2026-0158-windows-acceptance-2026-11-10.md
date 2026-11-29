# ZP-2026-0158 Windows x64 验收（2026-11-10）

## 版本与范围

主机Windows 验收主机，Windows 11 `10.0.26300` x64，WebView 渲染，Pi SDK 1.3.0、随包 Node 24.21.0、受管 CPython 3.12.16 / Pillow 13.0.0。源码基线为 `3ffe8d2655d36cf2bacea6855b4a76c890f7c3cc` 加本轮未提交修复（dirty），作者组件 0.3.0、固定来源 `a61c90105a6289315da131737739bce9c1d432e3`。本轮只覆盖 Windows 侧；macOS 的 readiness 故障注入由同期 [macOS 最终增量报告](./ZP-2026-0158-mac-final-acceptance-2026-11-10.md) 验收，任务继续位于 verifying。

正式 updater、Authenticode、macOS 公证、DComp 和交互式系统文件选择器不在本轮范围。此次不新增图片生成，复用此前获准生成的星灯 1.0.1 包。

## 实机暴露的问题与修复

1. Windows canonical workspace 使用 `\\?\` 前缀，renderer 拼接的 `/inbox/...` 或 `/authoring/...` 形成混合分隔符。原生探针确认普通路径及纯反斜杠扩展路径可读，混合路径返回 Windows 错误 123。读包入口已有处理，inbox 投递与安装提交入口遗漏，分别表现为 `invalid-path` 和 `install-failed`、尚未创建安装 job。两个入口现复用 `normalize_package_path_separators`，在授权前正规化，后续验证和 I/O 使用同一路径；遍历、重解析点、scope、request 和 payload 哈希检查保持有效。Windows 回归实际完成源路径检查 → inbox → 安装快照持久化，并拒绝替换后的载荷及 inbox 外源文件。
2. 原生 Grsai 构包清空 Python 子进程环境后遗漏 `SystemRoot`，随后的 Node canonical validator 在 `ncrypto::CSPRNG(nullptr, 0)` 初始化断言失败。Windows 现仅补回该系统变量，仍清空其余继承环境。完整透明图 → Python assembler → Node canonical fixture 修复前失败、修复后通过。
3. 验收 fixture 曾把纯文本失败码当 JSON 解析，掩盖底层失败并超时；现记录低敏错误并结束回复。聊天 observer 现检测当前轮终态，并使用生产 controller 的当前 UI session ID，复用空白草稿，避免跨宠后的全局持久 active ID 或尚未落库草稿导致假超时。成功回复仍精确核对，不伪造工具结果。

## 隔离 WebView 全流程

入口：`node ops/run-authoring-webview-e2e.mjs`，以 `ZPET_AUTHORING_GENERATED_PACKAGE` 指向既有生成包。最终报告 `local/e2e/pi-images-webview/1794317550851/report.json`：`outcome=pass`，四动作 63 项应用断言、28 项动作运行检查和 28 项汇总检查通过。debug EXE SHA-256：`0e929c2b0f582415c912d25c8adffa6e6e26767ed76f923b9c42cf78ef30241f`。

| 动作 | 应用断言 | 实际结果 |
| --- | ---: | --- |
| 默认宠附件制作 | 20 | 附件交接、逐次 Skill 确认、受管构包、select / inspect / install / status 全部成功；安装 committed，原宠保持 active，显式激活后图片解码成功 |
| 聊天重开 | 9 | 回复、完成任务、安装终态和套组字段持久化，未重新构包或安装 |
| 新宠外部图片制作 | 21 | 显式激活新宠、外部单文件审批、独立 workspace、构包与安装 committed；新宠保持 active，产物为另一套组 |
| 既有生成包安装 | 13 | 无新增 Skill 或生成请求，真实包交接、安装 committed、显式激活，2048×2048 图片解码并呈现 |

runner 另以 canonical parser 独立核对版本、图片字节、动作组、头部点击 route、persona/lore、工程源树与版本化 exports。默认宠和新宠各有独立构包输出，三笔安装 job 均 committed。生成包 SHA-256 为 `bbb6f9780b016f0c0c8ab1034d21cf4ef08e54a72b6148e4416f55316d3aab94`（2,346,013 bytes），安装交接保持原字节。秘密扫描完整：业务文件 148 个，排除唯一凭据文件和登记的平台 WebView 产物，泄漏命中 0；隔离 profile 已清理。

该 WebView 流程使用 loopback provider。真实 Provider 证据如下，二者不混写。

## 真实 DeepSeek 图片与工具同轮

用户指定的 DeepSeek 官方 API 笔记及其链接凭据作为来源；密钥未进入仓库、报告或命令行。Windows 当前源码运行：

```text
cargo test --lib real_vision_provider -- --ignored --test-threads=1
2 passed; 1 failed; 17.80s
```

- `view_image_against_a_real_vision_provider` 通过：生产 `stream_impl` 中 `deepseek-flash` 按明确只读指令调用 `view_image`，同轮后续请求含实际图片投影；两次请求身份、图片中的随机数字及颜色、源文件不变断言通过。此项证明真实图片工具路线；严格的应用工具同轮由后续专门测试核对。
- `analyze_image_against_a_real_vision_provider` 通过：原生视觉子请求识别合成图片事实。
- `text_main_model_delegates_to_a_real_vision_provider` 的主模型 → 视觉模型 → 主模型三请求及投影断言通过，但模型把随机数字 `4500` 识别为 `yS00`，最终 OCR 精确断言失败。未重试，不把本组三条测试写成全通过；这是补充委托识别路线的准确率局限。

endpoint 为 `https://api.deepseek.com`，视觉模型 `deepseek-flash`，文本模型 `deepseek-v4-pro`。凭据经内存交给测试，在仅当前用户可访问的临时目录内由生产凭据解析器读取；结束已清理。无新增生图，未记录 usage 的缺失不视作零费用。原始脱敏回执 `local/verify/zp0158-windows-20261110/real-provider-receipt.json`。这是生产 native 流测试，不宣称同一真实账号已在安装版 WebView 内完成制作全过程。

随后新增并单独运行 `authoring_check_and_image_share_a_real_provider_task`（ignored，需显式凭据），一次通过：1 passed / 0 failed，7.03 秒。生产 `stream_impl` 同一任务内顺序执行 `authoring_check`（明确属于 `APP_TOOL_NAMES`）和 `view_image`，两项原生操作成功，共三次真实 `deepseek-flash` 请求。最后请求同时包含应用工具的 `readinessVersion` 和实际 `image-content`，图片随机数字及红/蓝颜色断言通过，源文件字节未变，任务 completed，无残留审批。这补齐本任务要求的“真实图片 + 至少一次应用工具同轮”证据；没有重试或新增生图。脱敏回执 `local/verify/zp0158-windows-20261110/real-authoring-image-receipt.json`。前述委托 OCR 失败仍保留。

## NSIS 与离线运行

使用独立产品名 `z-pet-authoring-acceptance`、identifier `com.qzq.zpet.authoring-acceptance` 构建 NSIS，关闭 updater artifacts。安装、运行、卸载只操作该身份与隔离 profile。

安装布局含 `authoring/python`、`authoring/components`、`skills/zpet-character-production/scripts/assemble.py`、`pi`、`zpet-node.exe` 及 CPython / Pillow 许可。以只含 Windows 系统目录的 PATH，在 checkout 外工作目录运行随包 Python/Pillow、Node、Skill assembler 与 canonical parser：生成 manifest v3 包、工程源树与版本化 export，字节一致。另核对 Pi / 作者组件清单逐文件长度与哈希，已安装 EXE 的 `--check-pi-runtime` 返回 `ok=true` / SDK 1.3.0。

隔离安装版通过外部公开安装通道消费同一星灯包，operation `zp0158-windows-generated-installed` 为 committed、attempt 1，原 default-suite 仍 active。显式激活 `zp0158-windows-generated-visible` 为 committed；Windows 实际窗口观察到默认猫娘与星灯均完整可见，星灯保留青绿色灯身、暖色星脸、提手、围巾与双脚，无矩形图片底。窗口捕获只用于本机观察，不提交截图。

最终 NSIS 为 69,282,166 bytes，SHA-256 `a449df69d23960f8591f66ba9d4620c89b1b8164d79a7cbee9087fc17e91109f`；安装后 2,670 文件 / 225,314,124 bytes。源 commit 加本轮生产代码修复和 observer 改动参与构建；其后仅增加 ignored 的真实同轮测试与验收文档，发行运行时代码未再改变。

同一源码/前端下仅移除 `authoring/` 资源重建基线 NSIS：53,902,906 bytes，受管作者资源带来的安装包增量 15,379,260 bytes。执行当前安装 → 静默卸载 → 无作者资源基线安装 → 静默卸载 → 当前包恢复；基线确实缺少 Python/作者组件，恢复后 Python、canonical validator、组件清单和 Skill 入口的五个关键文件哈希完全一致，再次离线 canonical 构包通过。这是隔离 NSIS 的卸载/干净安装替换，不冒充同版本 repair、正式 updater 或用户数据迁移。回执 `local/verify/zp0158-final/{build-receipt,installed-receipt,size-comparison,replacement-receipt}.json`。

最终当前包恢复后重跑 checkout 外的离线构包及随包 Pi 握手，再经公开安装通道安装并激活星灯，实际窗口复核通过。实例随后退出，隔离验收产品卸载；用户日常安装身份未修改。

## 工程验证与保留

- `cargo test --lib -- --test-threads=4`：720 passed，0 failed；包含 Windows 路径与 Grsai canonical 回归，真实 Provider 测试需显式 opt-in，忽略数随本轮新增测试由 16 增至 17。
- `npm test -- --maxWorkers=4`：409 文件通过 / 1 跳过，5,816 项通过 / 19 跳过；四动作 WebView 与最终 NSIS 构建均执行 `npm run build`（Pi、作者组件、tsc、Vite）并通过。
- `npm run docs:index`、`npm run docs:check`、`git diff --check` 通过。Rust 与构建仍有既有 unused/dead-code 和 Vite chunk 提示；未进行无关格式清理。
- 原始回执、构建日志、忽略的 NSIS 与本机产物位于 `local/e2e/pi-images-webview/1794317550851/`、`local/verify/zp0158-windows-20261110/`、`local/verify/zp0158-final/`，保留到任务合入或最多 30 天。本报告持久保存方法、结论、哈希与局限，不保证临时数据永久可读。
