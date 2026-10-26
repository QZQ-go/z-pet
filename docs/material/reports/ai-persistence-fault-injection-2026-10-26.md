# AI 配置持久化故障注入验收（2026-10-26）

关联：[ZP-2026-0084](../../tasks/verifying/ZP-2026-0084-ai-bootstrap-readiness-and-persistence.md)（bootstrap 降级 / 重试 / 晚到恢复 / 重启一致）、[ZP-2026-0093](../../tasks/verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md)（发行 E2E 门禁的最后一项）。本报告是两任务共用的脱敏回执，不替代维护者验收。

本报告包含两个受支持平台的完整回执：macOS arm64（2026-10-26 11:00，工作区构建）与 Windows x64（2026-10-26 13:36，干净提交 `fa7adfab` 构建）。两者动作与检查数一致（16 动作 / 439 项 / 107 项编排检查）。

## 基线与方法

- macOS 基线提交 `65b561506f94ab3dbd35c132464ac84d69a7124a`（dev），报告 `workingTreeDirty=true`：该轮回执对应注入实现与断言尚未提交的工作区，不冒充包含修复的提交构建。
- Windows 回执为**干净提交构建**：`fa7adfab68c20b5e89ff73ca5333026eb8fcf471`（dev），`workingTreeDirty=false`，无需附加说明。
- 入口 `npm run ops:ai-release-e2e`；唯一隔离 identifier、隔离 HOME / AppLocalData、私有 Node / Pi、双 loopback fixture（仅 127.0.0.1）。合成 token 全量扫描（stdout / 报告 / credentials.json 之外的隔离文件，含 WebView 持久网页存储）。
- 随包 Pi SDK 1.3.0、Node 24.21.0；chat 协议 6，catalog / operation 协议 7。两个平台的随包运行时哈希在回执 `meta.runtime` 中分别校验。

## 注入手段（本次新增）

| 故障 | 手段 | 位置 |
| --- | --- | --- |
| 加载超时 / 挂起 | canonical store seam：真实 store 照常构造，只延迟或挂起首个 attempt 的 promise 解析 | `src/bootstrap/e2e-ai-persistence-fault.ts`（仅验收视图导入） |
| 读权限失败 | 真实文件权限：`chmod 000`（POSIX）/ `icacls /deny Everyone:(R)`（Windows） | `ops/e2e-ai-fault-injection.mjs` |
| 磁盘写入失败 | 真实文件权限：`chmod 0400`（POSIX）/ `attrib +R`（Windows） | 同上 |

- 注入对象是插件 store 的 canonical 文件 `<AppLocalData>/ai-settings.json`。它在 Rust 侧的读写是直接 `fs::read` / `fs::write`，不会像本机凭据文件那样在读写前把权限重设成 0600 / 0700，因此权限故障不会被应用自身"治好"。
- 每次注入后自检：同一用户对该文件的读（或写打开）必须真的被拒绝；`effective=false`（例如以 root 运行）直接判失败，不把"没注入成功"当成通过。动作结束后恢复权限并再次自检，避免污染后续动作。
- 超时无法用权限制造（权限只会让读立刻失败，不会变慢），因此在 canonical seam 注入；被验证的降级判定、`retry()`、晚到结果作废、窗口级共享仍是生产代码路径，真实 store 也真实构造。
- 凭据文件（`~/.zpet/credentials.json`）权限故障**不注入**：`prepare_local_credentials_parent` / `set_private_file_permissions` 在读写前重设 0700 / 0600，chmod 类注入会被应用自己修复，不能作为有效故障证据。这是本轮明确记录的能力边界。

## 断言矩阵（动作 → 关键断言）

| 动作 | 检查数 | 关键断言 |
| --- | --- | --- |
| `fault-seed` | 9 | 基线连接真实落盘；`refresh()` 读回同一 id / model；原生凭据存在；refs 列表含该 ref |
| `fault-load-timeout` | 26 | `fault=load-hang` 首个 attempt 永不返回 → degraded(timeout) → 真实控制台只读失败表面（失败原因 `timeout`、重试按钮在、添加模型隐藏、服务列表隐藏）→ 点击"重试加载"按钮 → 恢复正常表面且显示 baseline chip → 迁移序列恰为 `degraded:timeout,ready`、attempts=2、ready 实例唯一 → `releaseHangingLoad()` 后晚到结果不重新发布、不替换已就绪实例；第二 `pet-chat` 窗口 `fault=load-timeout:2500` 不重试，degraded 后 2502ms 靠晚到 ready 自行恢复，并读到同一连接 |
| `fault-settings-read-denied` | 16 | 真实 EACCES → degraded(load-failed)（非 timeout）→ 控制台失败表面 / 重试按钮在 / 添加模型与服务列表隐藏 → 重试在故障未恢复时仍 degraded、reason 不变、attempts=2、无 ready 迁移 → 第二 `pet-chat` 窗口同因降级（`bootstrap-load-failed`），不出现"主窗口可用、聊天窗口不可用" |
| `fault-settings-write-denied` | 13 | 读取仍 ready 并显示 baseline → 保存新连接后 `flush()` 抛出原生 `Permission denied (os error 13)` → 草稿保留在内存 → 磁盘重读后该连接不存在、记录数与 baseline id 不变、控制台不再显示它 |
| `fault-restart-consistent` | 12 | 权限恢复后冷启动 ready、无降级迁移；读回与 seed 相同的 configurationId / credentialRef / model 与选模；失败的写入仍不存在；原生凭据与 refs 仍在 |

编排层另有 9 项跨动作断言：三项重启身份一致、选模一致、`degraded:timeout,ready` 且 attempts=2、晚到恢复 ≥2000ms、读权限失败重试后仍单状态、写失败为原生 IO 错误、写失败未改变 canonical 记录数。缺少任一 facts 或任一项不一致都会让门禁非零退出。

## 平台回执

| 平台 | 完成时间（Asia/Shanghai） | 动作 / 检查 | 编排检查 | secret 扫描 | 结果 |
| --- | --- | --- | --- | --- | --- |
| macOS arm64，Darwin 27.0.0 | 2026-10-26 11:00 | 16 / 439 全通过（含故障 76 项） | 107/107 | 22 文件，655,422 字节，0 泄漏、0 错误 | pass |
| Windows x64，10.0.26300 | 2026-10-26 13:36 | 16 / 439 全通过（含故障 76 项） | 107/107 | 292 文件，17,049,624 字节，0 泄漏、0 错误 | pass |

- macOS 完整 JSON 回执 SHA-256：`cdf538ccc9c56249eb29b86ab230c36defe46a439cc2766745f5a373950e3d23`；原始回执为本机 `local/e2e/ai-release-e2e/2026-10-26T03-00-54-502Z/report.json`（不入库）。最终源码上另有两次等价的完整通过运行（`98e9da86…`、`9fc7d729…`），检查数与扫描统计一致。
- Windows 完整 JSON 回执 SHA-256：`4f3928aabef6a72296bd7c73b56fde4d0114d616da1f55158d1540c442a2c287`；原始回执为本机 `local/e2e/ai-release-e2e/2026-10-26T05-36-58-830Z/report.json`（不入库），整套门禁耗时约 4 分 50 秒。动作分布与 macOS 逐项一致：`configure` 238、`connection-entry` 44、`fault-load-timeout` 26、`restart` 22、`fault-settings-read-denied` 16、`model-pool-verify-chat` 15、`fault-settings-write-denied` 13、`fault-restart-consistent` 12、`fault-seed` 9、`model-pool-empty-readd` 8、`model-pool-only-save` / `model-pool-restart-delete` / `backup` 各 7、`fresh` / `cross-window` 各 6、`cleanup` 3。
- macOS 注入事实（取自回执）：`read-denied` / `write-denied` 自检均为 `EACCES`，恢复后文件模式回到注入前的原值；`fault-load-timeout` 的 `transitions=degraded:timeout,ready`、`attempts=2`、`lateRecoveryMs=2502`；`fault-settings-write-denied` 的 `writeError=Permission denied (os error 13)`；故障动作前后 canonical 记录数一致。
- Windows 注入事实（取自回执）：`read-denied` / `write-denied` 自检均为 `EPERM`（`icacls /deny *S-1-1-0:(R)` 与 `attrib +R` 真实生效，恢复自检均通过）；`fault-load-timeout` 的 `transitions=degraded:timeout,ready`、`attempts=2`、`lateRecoveryMs=2515`；`fault-settings-read-denied` 的 `transitions=degraded:load-failed`、`attempts=2`；`fault-settings-write-denied` 的 `writeError=拒绝访问。 (os error 5)`（原生 Win32 拒绝，不是 JS 包装错误）；`configurationCount` 在全部故障动作前后保持 13。
- 单独运行故障组也能通过：`npm run ops:ai-release-e2e -- --action fault-seed,fault-load-timeout,fault-settings-read-denied,fault-settings-write-denied,fault-restart-consistent` → `SUBSET CHECKS PASSED`（5 动作 76 项 + 9 项跨动作，25 秒量级）。

## Windows 宿主机回执（2026-10-26 已执行）

Windows 的注入走 `icacls /deny *S-1-1-0:(R)` 与 `attrib +R`。该形态此前只由 `ops/e2e-ai-fault-injection.test.mjs` 的静态契约锁定，2026-10-26 已在本机 Windows x64 实机跑通完整 16 动作：

```powershell
npm run ops:ai-release-e2e
```

实际观察（与 macOS 的差异）：

- `fault:*:fs-injection-effective` 的自检错误是 `EPERM` 而不是 POSIX 的 `EACCES`；两者都表示同一用户已被拒绝，脚本按"非零 / 拒绝"判定，不绑死具体 errno。
- 写失败的原生错误文本随系统语言本地化：本机为 `拒绝访问。 (os error 5)`，英文系统会是 `Access is denied. (os error 5)`；断言只要求"原生 IO 错误 + 未落盘 + 记录数不变"，不匹配具体文案。
- `fault:canonical-settings-file-located` 命中隔离 profile 的实际 AppData 根，没有落到真实用户目录；secret 扫描因 WebView 持久网页存储与运行时资源更大（292 文件 / 17 MB），仍为 0 泄漏。
- `attrib +R` 只置只读属性、不改变 ACL，恢复后写入立即可用；`icacls` 注入后恢复的是原始 DACL，恢复自检 `fault:*:fs-injection-cleared` 在两次注入动作上均通过。

## 剩余风险与未覆盖

- 两个受支持平台（macOS arm64 / Windows x64）的当前工件均已跑过完整门禁，双平台回执见上表；其余平台仍不构成发行门禁证据。
- 加载超时是 seam 注入，不代表"某平台真机上确实发生过 >1.5s 的文件读取"；它证明的是超时判定、降级表面、重试与晚到结果作废这些行为正确。
- Windows 的权限注入依赖当前用户不在 `Everyone` 组豁免范围内（普通桌面用户成立）；以服务账户或提权路径运行时自检会判失败而不是放行。
- 未覆盖：凭据文件权限故障（应用自愈，见上）、崩溃 / 掉电导致的部分写入与文件损坏、跨 WebView 同时读改写同一文件的原子性（既有已知残余风险，不在本轮范围）、安装器（dmg / nsis）级安装 → 卸载 → 重装链路。
