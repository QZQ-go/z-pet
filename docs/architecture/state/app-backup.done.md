# 应用备份边界

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-30（动作台词与描述的备份差异）
> 更新触发：ZP-2026-0067 Wave 4 备份迁移至 preferences repository port
> Verified: 2026-12-30
> Code-Anchor: src/backup/backup-service.ts#createBackupService
> Product-Decision: [ADR 0020](../../KB/decisions/0020-app-owned-default-xiaoz.md) 将内置小 Z 改为稳定应用身份；本文中的 template-seeded 备份和恢复逻辑是当前实现事实，由 [ZP-2026-0238](../../tasks/ready/ZP-2026-0238-app-owned-default-xiaoz.md) 实现与验证

## 格式与职责

`.zpetbackup` 是版本化 ZIP，包含 `manifest.json`、`suites/N.zpet`，以及用户显式选择时的 `credentials.enc.json`。外层 manifest 的 `format` 为 `zpet-backup`，当前导出 `version: 3`，继续读取版本 1 / 2。版本 2 允许空套组列表与 `activeSuite: null`，表示源端选中无需备份的原样内置桌宠。版本 1 仍要求有效的套组索引。内层 `.zpet` 独立版本化，同一备份可包含纯图 v3 与含短片 v4。含 v4 套组的备份须由支持 v4 的应用恢复。

`src/backup/backup-format.ts` 负责字段白名单、便携连接身份、套组 SHA-256、条目名称和数量/尺寸检查。公开连接不包含本机 credential ref、测试记录或原始 provider 数据，URL 去除认证信息、query 和 fragment。套组复用已有 archive parser。外层归档、外层解包条目和各内层套组的累计展开素材与预览分别受备份字节上限约束。解析每个内包时传入剩余展开额度，并执行该桌宠包自身的限制。原生不把外层 ZIP 路径直接解压到文件系统。

`src/backup/backup-service.ts` 负责导出快照、预览、安装套组和合并配置。它只读取正式设置与套组 API，不打包应用数据目录。公开偏好只包含 petScale / performancePowerMode。包内连接身份为 `connection-N`；恢复时生成 `backup-UUID-N` 连接及独立 credential ref，重映射模型选择，实际恢复的套组重新分配身份。

`src/backup/backup-suites.ts` 将 `template-seeded` 套组与当前同版本的内置模板内容比较，仅排除未修改的内置桌宠。用户副本、编辑过的模板、未知模板和旧模板版本均保留。恢复时对比解析后的完整套组 manifest 和素材字节，有预览的包也保留。模板 v8 的台词、时点与描述均参与比较，仅修改其中一项也会备份。原样模板可以有系统短片分页，页大小相同但成品字节不同的套组仍作为修改过的内容恢复。跳过不改写原文件或凭据认证上下文。套组索引按原包映射，预览只计实际新增数。源端 activeSuite 为 null 或对应被跳过的内置套组时保留目标端当前选择。

恢复安装复用普通 `.zpet` 导入，在创建新的备份套组身份时补回包中已知模板的 `template-seeded` provenance。它用于延续模板关联、恢复默认策略，以及异闻的小Z候选发现。普通包导入仍为 `imported`，未知模板不补回。异闻有独立默认角色兜底，provenance 不再决定默认篇章的可用性。既有已恢复为 imported 的套组不通过名称猜测或自动改写。v4 短片随套组恢复绑定、启用状态和成品分页。恢复安装重做像素检查并生成可重建的点击轮廓。备份只存当前套组，升级的上一版本恢复槽及本机短片、台词和两项互动开关均留在本机。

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

- `src/backup/backup-service.test.ts`：跨实例恢复、人格/素材、身份映射、重复导入、内置桌宠排除与编辑保留、空套组与旧格式兼容、错误密码、失败撤回与包校验。
- `src/console/backup-panel.test.ts`：密码校验、取消、重试、忙碌、键盘与焦点。
- AI settings / credential store 测试：持久化失败、并发版本保护、导入刷新与后续写入。
- Rust backup 测试：加密认证、选择范围、映射、事务撤回与文件边界；只使用临时 fixture。

产品范围见 [应用备份](../../product/应用备份产品说明.md)。

## 私人记忆 payload（ZP-2026-0130）

v3 manifest 的 `privateMemory: {version:1, entries:[{suiteIndex,content,sha256}]}` 按归档套组索引映射，正文与显式空状态明文保存，不包含宿主 ID、路径、revision、undo、迁移备份或已删除空间。UTF-8/Unicode、4,000 code points、摘要、重复/无归属条目和未知字段均校验。旧备份没有该字段即无记忆，不恢复导出时已被分享 exporter 丢失的旧摘要。

导出对每个有效 suite 读一致宿主快照，失败即终止，不能省略私人数据后声称成功。有初始化记忆（包括明确清空）的默认宠不再按公共模板相同而跳过，恢复时亦保留。普通 `.zpet` 仍剥离全部私人记忆。

恢复用本次新 suiteId 与新的本地 revision 1（已迁移、无撤销槽）；`assistant_memory_restore_stage` 先把 owner/changeId 记入已有 import journal，再写 unpublished 正文，随后 preferences CAS 发布归属。正常补偿/启动对账只清理可证明属于本次、尚未发布且 revision/changeId 未改变的产物，已发布或后续修改保留。`preferences_imports_finish` 完成归属对账后才报告成功，不新增第二套全局事务。UI 明确仅 AI 凭据加密，私人记忆未加密。

私人记忆已随 preferences 成功发布后，finalize 失败保留套组、AI、资产与记忆并明确报告部分恢复，留给启动对账；此时不再根据 preferences revision 回滚套组，因为后续记忆修改不会推进 preferences revision。
