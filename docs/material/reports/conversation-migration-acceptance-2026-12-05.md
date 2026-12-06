# ZP-2026-0195.6 合成 profile 历史迁移验收

日期：2026-12-05
环境：macOS 27.2.1、Apple Silicon、Node 24.21.0、Rust debug CLI
范围：仅合成 profile；没有读取、迁移或改写日常 profile。

## 验证内容

- 用真实 `z-pet --export-profile --to <目录>` 导出合成 profile。导出含 `chat.sqlite` 一致快照和附件文件，回执 `file_count=2`、`total_bytes=45060`、manifest SHA-256 为 `7296135f667ae035e73f5fb0670c93d22035f3b6f332a4881dfcf43ff7b8c214`。源 SQLite 在 WAL 模式下保持打开，已提交的 4 条消息在恢复后读回。manifest 不含 `-wal` 或 `-shm` sidecar。
- 将旧导出恢复到隔离 profile，恢复回执 `verified=true`，读回 2 个会话、4 条消息和 1 条附件记录。
- 使用 `ops:migrate-legacy-conversations` 从这份已校验导出生成独立 staging conversations 目录。源 2 个会话、4 条消息；目标 chat 索引保留 2 个会话、4 条消息；1 个纯文本线性会话迁入，生成 1 个 hosted attempt 和 1 个 Pi session。含附件的会话跳过，原因是不能从旧附件引用证明模型收到过实际图像内容。附件记录与文件保留在目标副本中。
- 稳定映射为 `legacy-chat` → `legacy-373cf234641b64015c216daa25086371`，Pi 文件哈希为 `d0cef0bd483426d9e4447c59b4c54a75f72ffd8b311fec312d012bb180e838e2`。工具审计、分支、未完成消息、缺套组和不支持的消息身份也有定向夹具，按原因留在旧展示记录中，不生成 Pi 工具结果。
- 迁入的历史 assistant 条目没有可用 token / cost 回执，Pi 存档中的相应 usage 数值保持 `null`，不伪造为零。
- 在五个边界强制 `SIGKILL` 并重跑，覆盖锁 staging owner 写入后、锁发布后、Pi 文件发布后、hosted 记录提交后和进度映射提交后。每次恢复都只保留一个会话绑定和一个原有 attempt，staging 锁通过 PID 检查回收。
- 从迁入后的 JSONL 通过随包 `session-worker.mjs` 冷开 Pi `SessionManager`，向本机 loopback Chat Completions 端点续聊。捕获的实际模型请求按顺序包含 2 轮旧 user/assistant 消息和本轮新问题，回复成功并写回新 Pi 条目。
- 把升级后的 conversations 分区单独导出并恢复到另一隔离 profile。恢复回执 `verified=true`，Pi JSONL、hosted-turns、chat 索引和附件均可读。升级后导出 `file_count=6`，manifest SHA-256 为 `abce834f5a2f9786139e843e83a2779df90ee7c3997a666cb85f64599daac608`。
- 在迁移后增加一轮 hosted attempt 并再导出 / 恢复。用 Pi SDK 从恢复后的文件路径重新打开 session，读回原有与新增两轮历史、两个 attempt ID 和四个稳定消息 ID。
- 修改原始导出中的附件字节后执行恢复，CLI 以 `integrity-mismatch` 拒绝，目标 profile 的 sentinel 文件保持不变。
- 在升级副本新增一条 hosted attempt 后再导出、单独恢复 conversations，读回 2 个 attempts、6 条消息。随后用迁移前备份恢复到隔离 rollback profile，回执通过，但只有原来的 4 条消息且没有 `hosted-turns.sqlite`。迁移后新增的消息不在旧备份中，回退前必须先导出升级后的数据。

## 验收回执

- 完整门禁：`npm test -- --maxWorkers=5`，449 个测试文件通过、6,417 项通过、1 项既有 skip。第一次默认并发运行有 1 个无关的 5 秒 jsdom/canvas 超时，单独重跑该文件通过，降低 worker 并发后全量通过。
- 构建与文档：`npm run build`、`npm run docs:check` 通过。
- 迁移测试：`npm test -- --run ops/migrate-legacy-conversations.test.mjs`，4 项通过（导入与五个边界的强退重跑、不同源快照拒绝续跑、损坏导出拒绝、迁移后 Pi 历史被改动时拒绝覆盖）。
- 合入 `dev` 前复核（同一 Node 24.21.0，默认并发）：`npm test` 449 个测试文件、6,417 项通过、1 项既有 skip，`npm run build` 与 `npm run docs:check` 通过。另用临时合成导出走命令行入口冒烟：源目录逐文件哈希不变，成功后无锁与临时目录残留，幂等重跑、拒绝接管无关目录、拒绝同源或嵌套目标、残留锁回收均符合预期；45 次双进程并发每次恰好一个成功、另一个报 `Migration target is already in use`。临时产物已清理，不作为长期证据。
- profile backup 原生测试：`cargo test --lib commands::profile_backup::tests --no-fail-fast`，10 项通过，包含 WAL 一致快照、分区恢复和篡改导出拒绝。
- 本机临时原始导出、staging 与恢复副本位于 `/var/folders/fr/wgqzmv_d4ln5xrtzq4xxhx780000gn/T/zp-2026-0195-6-jr87c7kr`，是临时文件，不属于长期原始证据。上文保留了重放所需的计数、哈希和观察结论。

## 未覆盖范围与交接

本轮没有切换日常 profile，也没有在完整桌面 WebView 中打开 synthetic profile。实际在用数据切换、维护者审阅以及回退到旧应用版本的实机演练归 `.7` rollout 与迁移 PR 确认。新内容从升级后备份恢复成功；旧备份回退导致新增内容缺失的边界已在合成数据上复现。
