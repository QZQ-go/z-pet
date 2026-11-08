# 自由活动离线一次性升级

适用：[ZP-2026-0167](../tasks/done/ZP-2026-0167-free-activity-semantic-decoupling.md) 的旧自由活动槽位升级。当前公开包是 manifest v3，内部 action groups v2、routes v1 和 preferences envelope v1 的版本独立。遵守 [ADR 0009](../KB/decisions/0009-no-legacy-data-compatibility.md)，正式数据迁移在 PR 明示范围与风险，取得维护者确认后执行。

本任务在 2026-11-06 由维护者明确指定“取消 PR、直接合入 dev，并修改正式数据”，已按该授权完成安装态及当前作者源升级；停机备份、离线 reference-engine 提交与独立回读见任务末尾回执。2026-11-08 已完成原生 GUI/AI 验收，维护者接受正式数据同字节副本作为最终证据，任务已归档；以下保留通用操作流程，不重复申请已获授权的迁移权限。

## 盘点与备份

从正式套组库及 package / template provenance 确定候选在用范围。源包用 metadata ID/version、素材摘要及必要的 persona/lore 结构摘要匹配；同名、同图或较新版本不能证明它就是安装态原件。已退役包和历史备份不升级。

备份包含 canonical、last-good、revision watermark、完整资产索引与图片，以及选定的在用源包、作者工程和所需系统素材。逐文件 SHA-256 读回，解析结构并抽样解码素材。运行中的稳定快照仅是候选备份：停机后须再次核对，不一致则重新备份。聊天库与凭据不属于本次转换输入。

## 安装态候选

```bash
# 默认只读；使用盘点得出的稳定 suite ID，重复 --suite 明确每个目标。
npm run ops:upgrade-installed-free-activity -- \
  --input /backup/app-data/state/preferences.json \
  --from legacy-rest-slots-v2 --suite <suite-id>

# 预建一个新的隔离目录；仅输出候选，不写 canonical store。
npm run ops:upgrade-installed-free-activity -- \
  --input /backup/app-data/state/preferences.json \
  --from legacy-rest-slots-v2 --suite <suite-id> \
  --output /isolated/candidate.json
```

工具要求 envelope v1、显式 canonical groups v2、routes v1、模板播放版本 2 和已解析时长。它保留 envelope revision、回执与迁移标记，保留未选套组，并同步选中套组在顶层的动作投影。四个旧槽位改成 `free-activity` 前，把旧隐式默认动效固定为显式选择；自有模板的 `baseSlot` 同步升级。过时的 appearance/settings 槽位投影只能在素材与配置已有 canonical 归属时移除；不能丢掉独有 user asset。

未知版本、缺少 canonical、混合旧/新槽位、重复/未知 ID、悬空路由、配置冲突或当前 validator 会删字段时拒绝。作者名一律保留，不以字符串判定系统默认。已升级数据返回 `no-op`，不新写候选。候选只能写到不同目录下的新文件，不允许覆盖输入、canonical、last-good 或符号链接路径。

## 源包与继续制作的工程

```bash
npm run ops:convert-legacy-zpet -- /source/pet.zpet --dry-run
npm run ops:convert-legacy-zpet -- /source/pet.zpet --output /isolated/pet.v3.zpet
npm run ops:convert-legacy-zpet -- /source/pet.zpet \
  --output-format directory --output /isolated/authoring
node ops/zpet-canonical-validate.mjs /isolated/pet.v3.zpet
```

转换器只读明确的旧包版本，输出经应用 canonical gate 判定。v3 重复输入明确拒绝；失败不覆盖原件或既有输出，输入与输出/报告别名也拒绝。dry-run 报告变更字段与警告。目录应保留 manifest、素材及 preview，可用当前工具重新打包并再次 canonical 验证，作为继续制作的候选源；不能只换成品却让旧作者脚本继续导出 v2。

canonical 通过不保证原始字段经普通 parser 全部保留。还须比较 raw manifest 与 parser 读回结果，尤其是历史 persona/lore 字段。若旧源含已退役上下文结构，应选用已确认的当前作者源或另行明确升级，不能把该历史原件覆盖为“已无损升级”。包素材 bytes 与 group/material/asset ID、作者名称/描述、路由、时长和模板分别核对；安装态有用户改动时，绝不能用源包重新导入代替安装态字段转换。

## 隔离验收、正式提交与恢复

1. 将整套备份复制到隔离 AppLocalData；在副本上用 preferences repository 的 CAS / operation receipt 提交候选，推进 revision 与 watermark 并保留 last-good。候选文件本身不是提交回执，不直接替换在线实例的 canonical。
2. 关闭并重新建立读取链路，核对所有 suite/group/material/asset ID、persona/lore、gallery、模板、时长与路由。用生产 exporter 重新导出并 canonical，再读回核对；只允许正常的 user/package asset ref 改写，素材 bytes 保持一致。
3. 模拟失败，在隔离目录从验证过的整套备份恢复，逐文件比对 state、索引与素材；只恢复 preferences 或依赖旧客户端回写均不合格。
4. 在 PR 记录具体目标、源版本、预期原件哈希、候选哈希、验证结果和回滚步骤。维护者确认后，停止明确实例，再次核对输入；正式提交候选并同步选定作者源。任一输入变化就重新盘点，不能用 `--force` 覆盖变化。
5. 重启配套新客户端，切宠并核对实际随机播放、素材、回落和 AI 行为；源包从更新后的作者工程重新构建并验收。真实链路和长期文档回填完成后才关闭任务。

旧客户端可能拒绝新包，保存升级数据也可能删除新字段。这是接受的后果，不维护 alias、双写、旧格式镜像或兼容导出。恢复必须同时选用验证过的成套数据和配套客户端/作者组件版本；单独 git revert 不能恢复数据。
