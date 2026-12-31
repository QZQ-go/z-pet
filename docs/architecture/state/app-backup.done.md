# 应用备份边界

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-31（内置小 Z 的独立私人记忆）
> 更新触发：套组备份范围、私人记忆归属、备份格式或提交与补偿边界变化
> Verified: 2026-12-31
> Code-Anchor: src/backup/backup-service.ts#createBackupService
> Product-Decision: [ADR 0020](../../KB/decisions/0020-app-owned-default-xiaoz.md) · [内置小 Z](./builtin-default-pet.done.md) · [ZP-2026-0238](../../tasks/done/ZP-2026-0238-app-owned-default-xiaoz.md)

## 格式与职责

`.zpetbackup` 是版本化 ZIP，包含 `manifest.json`、每个用户套组对应的 `suites/N.zpet`，以及用户显式选择时的 `credentials.enc.json`。外层 manifest 的 `format` 为 `zpet-backup`，当前导出 `version: 4`，继续读取版本 1 / 2 / 3。版本 1 要求有效的套组索引，版本 2 起允许空套组列表与 `activeSuite: null`。内层 `.zpet` 独立版本化，同一备份可包含纯图 v3 与含短片 v4。

`src/backup/backup-format.ts` 负责字段白名单、便携连接身份、套组 SHA-256、条目名称和数量/尺寸检查。公开连接不包含本机 credential ref、测试记录或原始 provider 数据，URL 去除认证信息、query 和 fragment。套组复用已有 archive parser。外层归档、外层解包条目和各内层套组的累计展开素材与预览分别受备份字节上限约束。解析每个内包时传入剩余展开额度，并执行该桌宠包自身的限制。原生不把外层 ZIP 路径直接解压到文件系统。

`src/backup/backup-service.ts` 负责导出快照、预览、安装套组和合并配置。它只读取正式设置与套组 API，不打包应用数据目录。公开偏好只包含 petScale / performancePowerMode。包内连接身份为 `connection-N`；恢复时生成 `backup-UUID-N` 连接及独立 credential ref，重映射模型选择，实际恢复的套组重新分配身份。

`src/backup/backup-suites.ts` 经 `isBuiltinPetSuite` 排除保留身份 `default-suite`。预览数量和索引均按用户套组列表计算，包含同名、同内容及多次导入的小 Z。源端选中内置小 Z 时写入 `activeSuite: null`，目标端保留自己的当前选择。空白安装选中源端用户套组时，按原包索引映射到本次导入的新身份。

恢复安装复用普通 `.zpet` 导入，以本次事务生成的 `backup-UUID-suite-N` 作为目标 ID，显式恢复公开人格和角色知识。外层套组条目只接受路径和摘要。内层包的名称、metadata 和来源均不能指定本机身份，旧备份中的包也按 `imported` 追加。v4 短片随套组恢复绑定、启用状态和成品分页。恢复安装重做像素检查并生成可重建的点击轮廓。备份只存当前套组，升级的上一版本恢复槽及本机短片、台词和两项互动开关均留在本机。

`src/console/backup-panel.ts` 复用高级设置行与公共二级窗口，提供密码确认、导入预览、忙碌状态和失败重试。界面不获取备份凭据明文，密码不持久化。

## 凭据例外

这是维护者确认的可选应用备份例外，不改变 suite / chat / runtime 无权读取凭据的规则。`src-tauri/src/commands/backup.rs` 的五个 command 只允许 `pet-console` 调用：

- `backup_read_file` / `backup_write_file`：只处理 `.zpetbackup` 文件，限制 544 MiB，以容纳一个 520 MiB v4 套组及归档清单和封装开销。拒绝符号链接，写入采用私有权限的原子替换。
- `backup_seal_credentials`：仅选择当前导出连接对应的本机 Key，兼容原有连接的旧 provider fallback，不读取环境变量、Hatch 或其他应用 auth store。
- `backup_restore_credentials`：验证密码、上下文与新 ref 后写入独立凭据，返回事务 ID。
- `backup_finish_credentials`：完成事务或撤回本次写入；撤回不覆盖其后被修改的凭据。

加密采用 PBKDF2-HMAC-SHA256（600000 次、随机 16 字节 salt）和 AES-256-GCM（随机 12 字节 nonce）。AAD 是所有公开文件名称及 SHA-256 的排序摘要，修改连接地址、manifest 或套组会导致凭据解锁失败。密钥衍生与明文序列化仅在 Rust 执行，敏感临时缓冲区清零。只加密凭据文件，不宣称整包保密。

保留 `ai-connection:backup-` 前缀作为导入连接的隔离凭据命名空间：缺少该 ref 的 Key 时不能回退到本机 provider / legacy Key 或环境变量；用户明确填写或解密恢复的连接级 Key 可正常使用。

## 保存与失败

先验证整个包与凭据，再安装带唯一 packageId 的素材；随后经 preferences repository reload 读取最新 canonical，通过 `AiSettingsStore.replaceState(next, expected)` 显式等待 AI 设置保存，再以 CAS 整库替换提交套组与偏好，最后完成凭据事务。空白安装才接管当前选择与应用偏好。

偏好读写经 `BackupPreferencesPort`（`readSnapshot` / `getRevision` / `replacePreferences` / `reload`，ZP-2026-0067 Wave 4，ZP-2026-0151 R4 收紧）：导出与导入候选都用 `readSnapshot()` 原子取得「snapshot + 它对应的 revision」，提交时把该 revision 作为 `expectedRevision` 显式传给 repository CAS——revision 已推进即 conflict 失败并要求重新导入，不再按当前 revision 匹配旧候选。补偿回滚同样绑定导入提交产生的 revision，且 before-image 取候选所基于的那份快照（而不是更早的 staged 状态）；外部提交后保留其更改、保留资产并报告部分恢复。

补偿的 revision 只取本次 `committed` outcome 的 `committedRevision`；`unchanged` 表示本事务没有偏好写入，不能据共享 service 当前 revision 推测提交归属。素材清理前重新读取 canonical，并核对当前套组和上一版本恢复槽对立绘及短片分页的引用。补偿冲突或引用证据不足时保留素材与 journal，并报告部分恢复。

若有限同 operationId 重试后仍未取得提交回执，service 返回 `commit-outcome-unknown`。备份导入保留可能已关联的 AI 设置、凭据和素材，保持 import journal 待启动 reconciliation 按 operationId 核对，并报告部分恢复；不能将未知状态当成普通存储失败执行回滚。

失败时尝试撤回 AI/偏好、本次素材和凭据；回滚前比较 revision 与 AI 状态，避免覆盖其他窗口的新修改。AI 与凭据存储新增显式刷新/持久化能力，防止导入后下一次凭据编辑用旧内存快照抹掉新 Key。固定错误文案阻止原始路径、Key 或底层异常进入 UI。

这是一组可回滚的应用操作，并非跨文件与 WebView 存储的崩溃原子事务；进程在保存中被强制终止仍可能留下本次新增数据。正常失败与清理失败必须区分，不报告虚假成功。原有对象不覆盖，重试可用。

## 验证入口

- `src/backup/backup-service.test.ts`：跨实例恢复、人格和素材、身份映射、重复导入、内置私人记忆与同名用户副本、伪造来源、空套组与旧格式兼容、错误密码、失败撤回与包校验。
- `src/console/backup-panel.test.ts`：密码校验、取消、重试、忙碌、键盘与焦点。
- AI settings / credential store 测试：持久化失败、并发版本保护、导入刷新与后续写入。
- Rust backup 测试：加密认证、选择范围、映射、事务撤回与文件边界；只使用临时 fixture。

产品范围见 [应用备份](../../product/应用备份产品说明.md)。

## 私人记忆 payload（ZP-2026-0130）

v4 manifest 的 `privateMemory` 使用版本 2。`entries: [{suiteIndex, content, sha256}]` 按用户套组索引映射，独立可选字段 `builtin: {content, sha256}` 专供内置小 Z。v3 的版本 1 只接受索引条目，v1 / v2 备份没有私人记忆。正文与显式空状态明文保存，不包含宿主 ID、路径、revision、undo、迁移备份或已删除空间。UTF-8/Unicode、4,000 code points、摘要、重复或无归属条目和未知字段均校验。

导出对每个有效 suite 读宿主快照，失败即终止。只有内置小 Z 时也能备份记忆，无需打包其官方素材。普通 `.zpet` 仍剥离全部私人记忆。

用户套组恢复用本次新 suiteId 与新的本地 revision 1（已迁移、无撤销槽）。`assistant_memory_restore_stage` 先把 owner/changeId 记入已有 import journal，再写 unpublished 正文，随后 preferences CAS 发布归属。正常补偿和启动对账只清理可证明属于本次、尚未发布且 revision/changeId 未改变的产物，已发布或后续修改保留。`preferences_imports_finish` 完成归属对账后才报告成功。

内置记忆只对应目标环境已有的 `default-suite`。服务在安装前确认身份并读取是否已初始化，偏好提交成功或无需变更后，仅对未初始化的记忆调用 `assistant_memory_write`，使用 `expectedRevision: 0`。显式清空也算已初始化。写入失败时复读宿主快照，保留并发写入的本机正文，仍未初始化时进入补偿。此路径与只接受新 ID 的记忆暂存命令分开。

私人记忆已随 preferences 成功发布后，finalize 失败保留套组、AI、资产与记忆并明确报告部分恢复，留给启动对账；此时不再根据 preferences revision 回滚套组，因为后续记忆修改不会推进 preferences revision。
