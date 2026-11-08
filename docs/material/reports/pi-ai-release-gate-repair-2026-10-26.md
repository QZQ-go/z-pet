# Pi AI 发布门禁修复与实机验收（2026-10-26）

关联：[ZP-2026-0093](../../tasks/done/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md)。本报告记录当前 Pi 路线返工，不替代 2026-09/10 的历史 native/genai 验收。

## 基线与方法

- 基线分支 dev，文档治理提交 610188918870f130eb3243e2457081b9727739fb，加验收当时尚未提交的本轮修复；报告 commit 字段是基线，workingTreeDirty=true，不冒充包含修复的提交。
- 入口 npm run ops:ai-release-e2e；每次唯一 identifier、隔离 HOME / AppData，固定合成 token、127.0.0.1 双 loopback fixture。清理继承的 provider 凭据、代理和 Pi / Node 执行覆盖。
- macOS 使用复制到 canonical 临时路径的完整 debug .app；Windows 使用独立目录中的 debug exe、私有 Node 与 Pi / skills 资源。两者是安装布局验证，不是 dmg / NSIS 安装器验收。
- 随包 Node 24.21.0、Pi SDK 1.3.0；chat 协议 6，catalog / operation 协议 7。检查 manifest 全部文件大小 / SHA-256 和包清单，再执行私有 Node 版本与主程序 --check-pi-runtime。该 CLI 自检验证主 worker ready，其他 worker 的实际行为由后续 GUI 动作验证。
- 11 动作依次验证 fresh、模型池仅保存、复用服务新增模型并验证及聊天、删空、冷启重加、配置失败矩阵、重启、跨窗口、备份恢复、双账号聊天入口、清理。筛选动作只可报告 partial-pass。

## 修复与边界

1. 去掉已退役 native/genai 固定后端；fixture 对齐当前流式 Responses，保留 18 场景 / 22 请求和原有负例、16-token 预算、无 tools、固定输入、store=false、stream=true。缺少、重复、未知或溢出的观察均不能通过。
2. Pi 恢复 HTTP 402、智谱四预设明确 1113 / 1214 和结构化 max_output_tokens 拒绝分类；错误正文读取有界，仅用于分类，不向 renderer / 报告输出原文。
3. canonical settings 与首启记录初读严格 reload，精确区分初始文件不存在与不可读 / 坏 JSON；首次保存与 defer/reset 可落盘。原生启动只创建本应用 AppData 根，Windows Roaming 不依赖 Local 目录副作用。
4. store 消费窗口补充 reload 权限，仍限定原 local-only 窗口；main 的 store 权限只来自临时 E2E overlay。涉及权限变更，合入前需维护者 PR 人工确认；未合并或正式发布。
5. 验收进程修正 macOS /var 符号链接路径，保持 Tauri 安全检查；stream 失败适配器读取 AiTextStreamError.chatErrorKind，不以旧 kind 字段降为 unknown。
6. 完整 UTF-8 结果解析、重复 / 损坏回执拒绝、进程树回收、真实失败 coverage 与合成 token 扫描均按失败关闭。扫描含 WebView 持久网页存储、UTF-8 / UTF-16LE 和大文件；仅排除精确 credentials.json，浏览器退出锁最多等待 5 秒，不完整仍失败。Windows Content.IE5 兼容 junction 仅在确认为同 profile 下的实际 IE 目录时沿目标扫描，不跳过缓存或修改 ACL。
7. 真实聊天驱动等待目标模型、canonical session 与 DOM session 就绪后输入，避免启动 intent 异步切换清掉草稿；先安装返回事件监听器再发送命令。合成测试密钥改为运行时构造，避免完整字面量进入 WebView JavaScript 编译缓存；扫描范围保留完整。

## 实机问题与进度

- macOS 首轮 fresh 成功、only-save 超时：实际缺少 store.reload 权限，同时首次文件不存在导致写前重读失败。修复后模型池五个动作全部通过。
- macOS CLI runtime 自检成功但 GUI probe 报 pi-runtime-invalid：临时 exe 路径祖先 /var 是 symlink，Tauri 在 main 前拒绝该路径。canonical 临时路径消除差异，无生产 fallback 放宽。
- macOS 2026-10-26 00:36:50 全量运行前 10 动作通过；cleanup 2/3，zero-connections 期望 0 实际 9，credential refs 已为 0。已用两项可控异步测试复现并修复 canonical 写队列旧完成覆盖较新本地删除的竞态；该失败回执不算通过，随后完整重跑的 cleanup 3/3 通过。
- Windows 独立 worktree 与公开离线依赖缓存已完成实际原生构建和随包预检。SSH session 0 创建 WebView 失败（0x80070578 / 无效窗口句柄），已切换当前登录用户的临时 InteractiveToken / Limited 单次任务验证；不保存密码、不提权、不设置周期触发，结束后删除任务。Windows Known Folder API 要求用户级根目录存在，隔离 profile 仅准备 AppData/Roaming 与 Local，由生产启动创建 identifier 子目录。
- macOS 后续配置矩阵出现 native 已记录结果、renderer 尚未续行的超时；未发现 native operation 死锁证据。仅在隔离验收 overlay 中禁用主 WebView 后台节流后，完整 11 动作通过。生产窗口配置不变，此结果不单独证明原超时的底层根因。

## 平台回执

| 平台 | 完成时间（Asia/Shanghai） | 动作 / 检查 | 编排 | 扫描 | 结果 |
| --- | --- | --- | --- | --- | --- |
| macOS arm64，Darwin 27.0.0 | 2026-10-26 00:56:24 | 11 / 363 全通过 | 83/83 | 17 文件，641,964 字节，0 泄漏、0 错误 | pass |
| Windows x64，10.0.26300 | 2026-10-26 00:59:21 | 11 / 363 全通过 | 83/83 | 292 文件，16,974,152 字节，0 泄漏、0 错误 | pass |

macOS 完整 JSON 回执 SHA-256：7f4e517c9163ca3199c193cefc73b15f3a435e1a7391bb409b0014fd59a99482。主程序 SHA-256：f36ba79d81fa08cb61d5828aed544cbe14b76f8d1b16fa4bdefceed1a34f19ec；Pi manifest SHA-256：8541ba06cd9ad772a755de0f4b2956826d51ee0ddbf1dd0c7e1a73a865b9eeb0，52 文件。原始回执为本机 local/e2e/ai-release-e2e/2026-10-25T16-56-24-237Z/report.json。

Windows 完整 JSON 回执 SHA-256：d7040f94aae52f9bd5d32eecdfc111ef2ca32dcb7e8136c0b8e02e82be7d3422。主程序 SHA-256：d7b52b2bb5cf6b70e174750891eb0b82232a9ea4320a08b61710ff95d912e525；Pi manifest SHA-256：0422e376af3b0ed6f145c079f3317fec0f247f578c0fd60734a0cfdc21331c28，52 文件。原始脱敏回执已回收到本机 local/e2e/ai-release-e2e/windows-20261026/report.json。两平台 runtime 主 worker 自检均成功，四个 worker 的文件哈希逐一记录在原始回执。

两平台动作检查数一致：fresh 6、only-save 7、verify-chat 15、restart-delete 7、empty-readd 8、configure 238、restart 22、cross-window 6、backup 7、connection-entry 44、cleanup 3；编排均 83 项通过。macOS 扫描一次完成，Windows 在 WebView 退出锁释放后第二次完成；两边唯一排除文件均为隔离 profile 的 credentials.json。Windows 构建后另确认 88 个 dist/assets JavaScript 文件均无两条合成密钥的完整字面量。

## 检查结果

- npm test：373 文件，5159 passed / 1 skipped（含队列、profile、扫描、真实 composer 驱动及有界进程回收回归）。
- npm run build：通过；只有既有大 chunk 提示。
- npm run docs:check：通过。
- 原生 AppData 目录定向测试：2/2，Rust 库重编译通过。
- macOS / Windows 完整 11 动作均通过。实机报告对应文档治理提交上的工作区修复，不声称为干净提交构建。

## 实机回执后的收尾修订

完整双平台回执后，独立审查补充了 runner 的异常进程收尾上界：父进程已退出但后代仍持有输出管道时，taskkill 与等待 close 共用 2 秒宽限期；到期关闭本次调用的输出句柄并明确返回超时 / 输出溢出失败，不按进程名清理用户应用。此异常分支新增 7 项可控回归测试，runner 定向 94/94、最终完整测试 5159 项通过；未为它重新执行两平台完整 GUI 动作；上述工件回执对应收尾修订前快照，正常成功路径不变。

## 保留的未覆盖项

- ZP-2026-0084 的实机加载超时、凭据 ACL 读取失败、设置 / 凭据磁盘写失败注入；目前对应单元与 bootstrap 证据不能替代实机注入。（2026-10-26 已由[故障注入轮](ai-persistence-fault-injection-2026-10-26.md)在 macOS / Windows 双平台补齐设置文件的读 / 写权限与加载超时注入；凭据文件权限故障按注入边界不纳入，原因见该报告）
- ZP-2026-0085 的安全确认及本轮 store 权限变更人工审核。（2026-10-26 维护者已接受三项安全边界与 `store:allow-reload` 四窗口权限扩张，Linux 认定为不支持平台；见 [0085](../../tasks/done/ZP-2026-0085-ai-credential-ipc-and-lifecycle-hardening.md) 与 [0093](../../tasks/done/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) 的验收记录）
- 真实 provider / 真实账单、操作系统 Accessibility 键盘输入、DComp，以及安装器安装 / 卸载 / 重装。
- 跨窗口非原子读改写的既有残余风险独立保留；本轮队列修复只解决同一 store 内旧写完成覆盖新修改。

两平台原始脱敏 JSON / Markdown 已保存在本机 local/e2e/ai-release-e2e，不入库、不保证长期保留；Windows 临时任务、进程、profile、传输文件与隔离 worktree 已清理，原工作区及共享构建缓存保留；长期结论与最终摘要保存在本报告。报告不保留密钥、用户聊天或 provider 原始错误正文。
