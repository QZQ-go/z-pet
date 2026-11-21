# 桌宠套组包显式升级与单槽恢复

- Status: accepted
- Date: 2026-11-21
- Deciders: qzq（产品规则）；实现按 ready task ZP-2026-0173 落地
- Sources: [ZP-2026-0173](../../tasks/done/ZP-2026-0173-suite-package-upgrade-and-recovery.md)、[ADR 0010](./0010-live-zpet-install-without-confirmation.md)

## Context

普通包导入需要继续表示“新增一只桌宠”。用户又需要一个显式升级动作，以避免安装新版后手动删除旧副本；升级失败或新版不可用时，用户还需恢复上一版本。跨 Preferences、installed asset index 与在线 job 的替换必须可重启对账，并且不能让恢复资源被孤儿 GC 提前回收。

## Decision

1. 普通 `suite_package_install` / `ops:install-zpet install` 永远创建新 suite。升级必须显式指定本机 `suiteId`，不得通过包名、`metadata.id` 或作者版本猜测目标。
2. 升级整包替换 suite 的 portable package-managed 内容，保留本机 suite ID 与 active suite selection。用户对这些包管理字段的本机编辑属于被替换内容。
3. 每个 suite 最多保留一份 preferences 内的本机 `PetSuite` 快照。它不是 `PetPortableSuite` 字段，不进入 `.zpet`；升级成功后槽位成为被替换的 current，restore 成功后 current 与 slot 在同一 CAS 中交换。旧槽位由本次成功操作覆盖，不建立无界历史。
4. 快照引用继续指向不可变 installed asset entries；资产引用计数同时覆盖 current suite 与 recovery snapshots。只有 canonical CAS 提交确认后才进行 GC。
5. Upgrade / restore 共用 app-owned 持久 job executor、preferences CAS、operation identity、commit evidence 与 imports journal。Upgrade identity 绑定目标 suite、payload SHA-256 与 expected revision；restore 绑定目标 suite 与 expected revision。未知提交结果必须保留素材并先按 evidence / journal 对账。
6. Recovery slot 无法读取时显示 corrupt 状态并拒绝恢复；聊天历史、助理空间、凭据、窗口位置及 app-scoped preferences 不进入包或恢复快照。
7. Console、typed app tools / Pi worker、外部 `pet-control` 与 external install CLI 只提交明确操作和查询 app-owned job；它们不直接写 preferences、asset index 或 receipts。

## Consequences

- 连续升级和恢复可在 current 与最近前一版之间往返，磁盘历史有界为一份 slot。
- Recovery snapshots 会延长其引用资产的本机生命周期；替换 slot 后，已不被任何 current / recovery suite 引用的资产可安全回收。
- 老客户端不认识 upgrade / restore 时按 capability 缺失拒绝；旧 install 命令维持新增语义。
- Preferences revision 变化会使已确认 upgrade / restore 失败并要求重新读取，不会静默覆盖并发编辑。

## Alternatives

- 让普通导入按同名或 `metadata.id` 覆盖：无法表达用户意图，且改变既有新增合同，拒绝。
- 把完整 `.zpet` 归档路径作为恢复槽：原路径可能被移动或删除，且复制归档与 installed asset store 的所有权重复，拒绝。
- 无限保存每次版本或多个回滚点：超出确认的单版本需求，产生无界本机存储，拒绝。
- 只保存 suite JSON 而不保护其资产引用：GC 后恢复会变为空壳，拒绝。
