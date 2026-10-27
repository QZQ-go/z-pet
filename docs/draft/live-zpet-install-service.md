# 运行中实例的桌宠包安装服务（已提升）

2026-10-27：维护者确认在线安装方向，并明确取消最终安装确认，MVP 不做导入操作控制。本方案已提升为 [ZP-2026-0153](../tasks/ready/ZP-2026-0153-live-zpet-install-service.md)，产品决定见 [ADR 0010](../KB/decisions/0010-live-zpet-install-without-confirmation.md)。后续范围、实现与验收以任务为准；本文保留调查脉络，不再承担开工计划。

## 调查结论

- 应用已有不停机安装代码：控制台与聊天工具都调用 importer 和原生状态提交。停机要求属于 [0148 离线运维脚本](../tasks/done/ZP-2026-0148-headless-zpet-importer.md)，外部脚本不能共享运行实例的进程内写锁。
- 现有 AI 安装依赖聊天窗口、活跃回合与内存 preview；workspace inbox 是投递协议，没有独立自动消费安装服务。
- 当前切换 active suite 会 cancelReply / stopActive，因此安装和激活必须分离，才能让制作新宠的 AI 继续工作。
- 现有 inbox 会把终态目录计入 16 项限制，journal/receipt 为 best-effort，且缺稳定 suiteId 结果；这些需随统一安装服务收敛。
- 推荐复用现有 TS parser/importer，由原生持有 app-scoped job、main 执行器完成安装。外部客户端使用持久投递、实例核验和回执；单实例 argv 只负责唤醒。
- canonical 提交成功而回执丢失必须可对账；执行器超时不能自动重派仍可能恢复的写入。详细契约已移入正式任务。

以上是 2026-10-27 代码与文档核查，不是本轮热安装或真机验收。

## 讨论中的取舍与最终裁决

初稿提出“自动准备预览，保留一次最终安装确认”。维护者随后明确：最终确认取消，MVP 不做操作控制。因此正式任务采用提交后自动校验/入库，预览只展示信息；无安装确认卡、信任勾选、awaiting-approval 或新增授权步骤。

统一导入校验后的 persona/lore，保留私密字段剥离；不覆盖已有套组、不自动切换当前桌宠。一般文件/终端和生成费用控制不在该安装任务中全局重做。用户明确只生成或只检查时不安装。

## 与制作工具链的关系

[ZP-2026-0152](../tasks/proposed/ZP-2026-0152-zpet-v2-package-assembly-convergence.md) 继续承接外部素材输入、最小槽位、provider 和 v2 工具入口；它不阻塞在线安装服务使用合法包独立实现和验收。

本地独立工具链 checkout eabfbf6 的 Hatch builder 已为 v2，通用 zpet CLI 仍是 v1；默认 18 槽为 17 required + 1 optional，但不支持自定义 profile。另发现本机默认 editable CLI 仍指向已移除的旧目录。相关事实已回填 0152，未执行生成或端到端兼容验收，也未核验运行实例的命令覆盖。
