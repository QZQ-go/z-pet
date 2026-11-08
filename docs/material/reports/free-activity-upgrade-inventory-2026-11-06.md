# 自由活动一次性升级：在用数据盘点与候选备份

日期：2026-11-06。关联任务：[ZP-2026-0167](../../tasks/done/ZP-2026-0167-free-activity-semantic-decoupling.md)。升级与恢复原则见 [ADR 0009](../../KB/decisions/0009-no-legacy-data-compatibility.md)。

## 本轮结论与边界

正式安装的 canonical preferences 为 envelope schema 1、revision 133，套组库包含 5 套，当前选中猫娘小 Z。5 套均存在旧自由活动槽位字段。本轮将这 5 套列为**候选在用范围**，依据是它们仍属于正式安装套组库；没有根据文件名或角色名扩展升级范围。退役、`do-not-import` 和既有备份目录不作为迁移输入。

本轮只读正式数据，并在项目忽略目录生成专用候选备份。应用采集时仍在运行；采集前、复制后和验证后，对 `state/` 与 `pet-images/` 的文件集合及 SHA-256 三次比较一致，因此文件快照内部未观察到变化。该结果是 **running-app 候选快照**，不是停机后的迁移提交点。没有停止应用、转换正式安装数据、覆写源包或进行升级后的真实窗口回读。

## 安装态盘点

| 角色 | 安装身份依据 | 动作组数 | 旧字段数 | 观察 |
| --- | --- | ---: | ---: | --- |
| 流萤 | package ID `qzq.q-firefly`，metadata 1.1.2 | 13 | 17 | 源包 34 张图片全部仍在安装态；安装态另外引用 2 张自定义图片 |
| 甘雨 | package ID `qzq.q-ganyu`，metadata 1.1.2 | 13 | 17 | 源包 34 张图片与安装态完整匹配 |
| 鲸鱼娘 | package ID `whale-maid-yuanqi`，metadata 1.4.0 | 17 | 17 | 22 张图片完整匹配；另有含当前 persona/lore 的同版本包 |
| 香奈美 | package ID `qzq.q-kanami-sticker`，metadata 0.1.0 | 7 | 9 | 7 张图片与该版本创作工程导出包完整匹配 |
| 猫娘小 Z | `template-seeded`，template `default-pet` version 4 | 17 | 14 | 系统 seed 的工作副本；没有外部来源包 |

旧字段合计 74 处，计数范围是每套组内部的 `actionGroups[].visualSlot`、`actionGroupsV2.groups[].visual.slotRef`、`appearanceRefs` / `appearanceSources` 的旧槽位键，以及 `createdActionGroups[].visualSlot`。同一事实的 flat / V2 投影分别计数；旧组 ID、素材 ID、素材文件名和 gallery 标签不计为必须退役的槽位协议。四个旧值为 `rest-phone`、`rest-tiptoe`、`rest-popsicle`、`rest-looking`。

5 套共引用 100 个独立 user asset ID。安装资产索引为 version 1、revision 350，共保留 156 条；备份保存整个索引及其素材字节，以便成套恢复。未引用条目仅随完整文件快照保留，不因此获得迁移资格。小 Z 还引用 23 个独立系统素材，已依据代码资产注册映射保存原始图片字节。

## 来源包映射与证据强度

以下 SHA-256 为源包字节的完整摘要；这些包在盘点时均为 `format: zpet` / manifest version 2。映射先比较 `metadata.id`，再比较 metadata version、包内全部图片摘要及安装素材摘要；角色名仅用于阅读。

| 角色 / 来源状态 | metadata version | 源包 SHA-256 | 匹配结论 |
| --- | --- | --- | --- |
| 流萤：与安装 metadata 相同的历史精确包 | 1.1.2 | `fdf84e0475ccc13c8a2c190dba74f2c4af5bb6fdfb54b5fe4663b70205251472` | 34/34 包图片均在安装态；不能覆盖安装态另外两张图片 |
| 甘雨：与安装 metadata 相同的历史精确包 | 1.1.2 | `3f0aa9ffa9c95794e84692ce23c468e2fbde81f646b58873b843b53e172dcbbf` | 34/34 图片双向匹配 |
| 鲸鱼娘：原始制作包，无 persona/lore | 1.4.0 | `2e01b839c6dd99f85c73060b37e79fbc3af85fc520e5fd29af856d35d64d2079` | 22/22 图片双向匹配；其摘要前缀与安装 namespace 相符，但缺少当前上下文 |
| 鲸鱼娘：补齐 persona/lore 的导出包 | 1.4.0 | `1156bba69b66158e361ac92d9487c1635d2802af0fc8baa986460d717b6091d9` | 同版本、22/22 图片及 persona/lore 结构化摘要均与安装态匹配，证据强于只比图片 |
| 香奈美：创作工程导出包 | 0.1.0 | `d033ca2d655191e7cf27eb255a74f1347cfc2692f24ae29edacc1779a46ef30a` | metadata ID/version 相同，7/7 图片双向匹配 |
| 流萤：素材库当前成品 | 1.1.4 | `8acbba14e9035993e64c5f65754f3a9829760b49cb159959a6279356247871de` | metadata ID 和 34 张图片相同，metadata version 与安装记录不同 |
| 甘雨：素材库当前成品 | 1.1.4 | `9f886b74d3f38af7485a5cd6ecd539a0593c7d6d50b9dca7143c2d35ef416ea7` | metadata ID 和 34 张图片相同，metadata version 与安装记录不同 |
| 鲸鱼娘：素材库当前成品及本地同字节副本 | 1.5.0 | `480e6d0aa127efe9b342d1c0a1ed2c546bf3ec461a3bddfc926941759e39f62c` | 22/22 图片及 persona/lore 与安装态匹配；与上一行鲸鱼娘含上下文包的 suite 内容相同，metadata version 不同 |

另外发现素材子目录内流萤 1.1.1、甘雨 1.1.0 的旧包，已记录并保留候选备份，没有选为在用源。包名、所在目录和“版本较新”都不能单独证明它是本次应该继续维护的作者源。

已确认的打包源类型包括角色配置与打包脚本、香奈美工程打包脚本、鲸鱼娘制作请求 / 动作计划和上下文导出脚本，共保留 11 份源文件候选副本。保存副本不等于已确认这些脚本仍是未来构包的权威入口；它们仍能产出旧格式这一事实需要在实际源升级范围确定后处理。小 Z 的系统 seed、资产注册表与打包资源由应用仓库版本承接。

## 候选备份验证

专用备份逻辑组成是 `app-data/state`、`app-data/pet-images`、`source-packages`、`producer-sources`、`system-assets`，另有私有 inventory、图片读回记录和 `SHA256SUMS`。原始副本保存在项目忽略目录，不进入 Git；本报告不公开私人路径、机器身份或 persona/lore 正文。

- 206 个已登记文件逐一重新读取，SHA-256 与采集时一致。
- 156 张索引内安装图片全部通过 Pillow 完整解码；文件字节数及宽高与索引一致。
- 23 张被引用系统图片全部通过完整解码与 SHA-256 读回。
- 11 个候选源包全部通过 ZIP CRC 检查；全部声明图片均成功解码，声明的 size 和可用的 sha256 与实际字节一致。
- 正式 canonical、last-good、revision watermark、资产索引和图片一并保存。采集不包含聊天库或凭据目录。

用于核对同一快照的摘要：

| 文件角色 | SHA-256 |
| --- | --- |
| canonical preferences | `da38f120b1ee58dfffe63f27fdb5c4f1f2212b2d1562bd3f5dd54b324830623e` |
| last-good preferences | `1c595110954728b7c9a066e948498391f7bc1c3ffcd17bf00093841bdba784a3` |
| installed-assets index | `7e935ff44bb60d9cbbd9f6fb5bda3f3d5cc06f3addd7c20dddf98867413d98d8` |

验证可在同等副本上重放：枚举文件并计算 SHA-256；解析 envelope / 资产索引；对每个 `installedPath` 校验字节数与图片尺寸；从 canonical 递归收集 user asset 引用并检查索引覆盖；对包运行 ZIP CRC 和图片解码；按 metadata ID/version 加全部图片摘要建立映射。通过哈希检查只能证明副本与当时读取的字节相同，不能替代 canonical 包校验、隔离升级/恢复演练或真实运行验收。

原始备份至少保留至 E 轮完成、升级后真实回读通过、维护者接受恢复点后再清理；本报告作为持久脱敏证据保留。原始副本没有上传到 CI artifact 或公共存储，不宣称其他环境可以直接访问。

## 真实写入前仍需明确的事项

1. 确认当前应继续维护的源包及作者工程：素材库当前 1.1.4 / 1.5.0 与安装 metadata 的历史精确版本并存，不能以同图或同名替代这一选择。安装态必须以字段转换保留用户修改，不以重新导入任何一个源包代替。
2. 在应用停机后重新核对 canonical、watermark、索引及素材摘要；若发生变化，重新采集并读回验证。当前候选快照没有证明未来停机时仍处于 revision 133。
3. 下节记录的隔离升级、canonical 和成套恢复已通过。正式写入仍需先明确源版本与作者入口，再取得维护者确认；隔离通过不能替代停机复核和实际重启验收。
4. 恢复需配套应用/工具版本与经过验证的整套数据；只回退代码或让旧客户端重新保存，不能恢复新数据。旧客户端保存可能删除新字段，是 ADR 0009 明确接受的后果，必须进入迁移交付说明与 PR。

本报告证明盘点和候选备份读回已完成，不表示维护者已经批准具体源版本替换、正式数据已经升级，或 E 轮全部验收通过。

## 同日隔离升级与恢复验收

安装态完整副本在保留 156 条资产注册与全部图片的条件下完成转换。5 套共 67 组，其中 17 组的旧自由活动槽位改为 `free-activity`，17 个旧隐式动效选择固定为原来实际采用的模板。稳定 group/material/asset ID、作者名称/描述、显式时长/模板、路由、persona/lore、gallery 与 provenance 均保留；没有用源包重新导入覆盖安装态。

| 角色 | 组 / material 数 | 升级组数 | 导出包图片数 | 当前读取、canonical、重导入 |
| --- | ---: | ---: | ---: | --- |
| 流萤 | 13 / 13 | 4 | 36 | 通过；包含安装态额外 2 张自定义图 |
| 甘雨 | 13 / 13 | 4 | 34 | 通过 |
| 鲸鱼娘 | 17 / 20 | 4 | 22 | 通过 |
| 香奈美 | 7 / 7 | 2 | 7 | 通过 |
| 猫娘小 Z | 17 / 22 | 3 | 1 | 通过；系统素材仍按 system ref 引用 |

安装态候选 SHA-256 为 `d475947e404c951a3aab2cc319d7330ce4526e630ec892433e7f953747035231`。在副本上通过生产 preferences repository 提交 revision 133 → 134，核对 last-good 为旧 canonical 原文、重新建立 engine 读回稳定、旧 revision 冲突、幂等重试与升级后 no-op。注入存储失败没有文件变化；在新隔离目录从完整备份恢复后，161 个安装态 state / 素材文件的集合与摘要全部一致。共享包导出按既有隐私设计省略 persona `memorySummary`，本地安装态完整保留该字段；不将这一行为称为共享包完整人格备份。

当前读取器会整理 `restConfig`，并为系统小 Z 补动作旧投影的 description 及中性 appearance ref；这些是派生投影，canonical 组、路由、素材和作者内容没有变化。工具额外以当前领域 sanitizer 严格比较 persona/lore，遇到未知字段等会被读回丢弃的输入时拒绝，不能仅凭输出 canonical 合法而报告内容保真。

源包隔离覆盖 7 个输入、187 份素材：4 个安装版本精确对照包，以及流萤 1.1.4、甘雨 1.1.4、鲸鱼娘 1.5.0。全部转换为 v3 并通过 canonical，所有非 manifest 条目字节保持一致；重复 v3 输入拒绝，无效输入失败不改原件或既有输出。历史流萤/甘雨 1.1.2 的 raw persona 字段在转换文件中保留，但当前 parser 会整理其旧结构，因此仅作历史对照，不能作为已无损升级的当前作者源。

流萤 1.1.4、甘雨 1.1.4、鲸鱼娘 1.5.0 和香奈美 0.1.0 已各生成独立 v3 authoring 候选目录，再从目录重构包并核对 canonical、组/路由/作者内容和素材字节。正式源替换建议采用这四个当前源及其 v3 authoring 目录，原历史包继续保留；仍需在 PR 中确认未来作者入口，避免旧脚本重新产出 v2。

复现流程：复制已验证完整备份 → 显式列出 5 个 suite ID 运行离线工具 → 用完整资产注册表执行应用 sanitizer → 生产 exporter 导出、canonical 判定、生产 importer 读回并逐素材核对 → 在副本上 CAS 提交和重开 → 注入失败 → 从原备份在新目录恢复并比较全文件摘要。原始运行脚本、候选、逐项 JSON 与截图保存在项目忽略的私有 QA 目录，未上传公共存储；本报告保留可复现步骤与脱敏结论，不保证其他环境可访问原始证据。正式 profile 和原源包均未写入。


## 同日正式迁移回执（维护者已授权）

维护者本轮明确要求取消 PR、直接合入 `dev` 并执行正式数据修改。PR #30 已关闭，实现 `0f0bb8b2` 已合入并推送。上述“尚未正式写入”的段落是本日初次盘点/隔离阶段记录；当前状态以下列正式回执及任务摘要为准。

停机后新备份重新读回 4 个 state 文件、索引与 156 图片，均与先前已审阅快照一致。正式安装态经 stopped-instance TS reference-engine offline CAS 提交至 revision/watermark 134，operation ID `zp0167-e-approved-installed-r133`；这不是 Rust native IPC 事务，写入窗口内应用保持停止。canonical SHA-256 为 `04a3f71d2bd8cabb2f520cc623bdf718cd0dd02763072d0b950f5e43b22bb7fe`，last-good 精确保留原 revision 133 字节。提交前后 5 套生产导出包 SHA 相同且 canonical 通过。

独立审计从旧版本事实推导并比较整个 preferences，确认 67 组、75 materials、100 个 user asset 身份及作者内容/人格/lore/路由/时长/图库/provenance 保真，17 个自由活动组完成升级，旧协议 slot 残留为 0。索引和全部安装图片逐字节不变，并再次完整解码。

4 个当前 v3 authoring 目录及 4 个逻辑成品的 5 份副本已正式写入，重构 canonical 与 97 素材字节独立验证通过。长期构包 helper 放在私人生产工具目录；相关旧角色入口限定退役，其他角色/配置保留，35 项生产入口与构包检查通过。源/producer 恢复集另外封存 12 个原文件并核对摘要，没有用重导入改安装态或升级退役历史包。

日常开发实例已正常重启，原生启动到 `window-ready`，数分钟后仍是同一 revision 134 和 canonical 摘要。原生截图肉眼审阅与正式 GUI/实际 AI 联动仍未完成，任务保持 `verifying/`；启动和磁盘读回不能代替该部分。备份及私有完整回执继续保留，未上传公共存储。


## 2026-11-08 最终验收补记

原生视觉、五套角色播放、AI 联动与三档控制台验证已补齐，见[最终验收报告](./free-activity-native-acceptance-2026-11-08.md)。维护者明确接受正式 revision 134 的同字节副本作为最终验收依据，[ZP-2026-0167](../../tasks/done/ZP-2026-0167-free-activity-semantic-decoupling.md) 已进入 `done/`。上述 2026-11-06 的 `verifying` 结论保留为当日阶段记录；正式数据未重新迁移，恢复点继续保留。
