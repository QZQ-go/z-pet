# KB

`docs/KB/` 是当前事实与决策的维护区，基于《AI 协作项目文档范式 v2.0》的 KB 平面。Agent 同步可核验事实，人类裁决产品方向、权限与重大架构取舍。本仓库采用**薄桥接**定位，不复制现有事实正文。

## 本仓库的事实主体

z-pet 已有成熟的当前事实层，它们就是本仓库 KB 的事实主体；已明确目标文档时直接读正文，需要定位时使用索引：

- [architecture/](../architecture/INDEX.md)：长期技术边界、职责划分与代码落点（文件名状态标记规则见其 INDEX）
- [product/](../product/INDEX.md)：用户能力与产品定义
- [design/](../design/INDEX.md)：视觉语言、布局与交互规范

`docs/KB/` 目录只承接现有目录没有家的当前事实：

- [decisions/](./decisions/README.md)：全局性轻量 ADR（架构 / 产品级决策记录）
- 未来如出现 ops、security、domain、integrations 类跨域事实，再按需建子目录

## 维护原则

- 只有稳定结论才进入 KB；探索中的假设放 [tasks](../tasks/README.md) 或 [draft](../draft/README.md)。
- Agent 在代码工作中同步受影响的代码位置、已验证行为与失效说明，并保留必要证据；普通事实同步不另建知识整理任务，也不重复请求已确认范围内的批准。
- 产品方向、权限扩大与重大架构取舍由人类裁决；Agent 提供依据和候选方案，确认后记录决策，不把实现事实自动提升为产品承诺。
- 与代码冲突时先核对当前代码 / 运行证据，在当前工作中修正文档；跨域核验、批量过期治理或需要独立验收的知识整理才另建任务。
- 不在 `docs/KB/` 下复制 architecture / product / design 的正文；同一主题只允许一个权威正文。
- 重大架构 / 产品决策进 [decisions/](./decisions/README.md)。

## 新文档元数据建议

在 `docs/KB/` 下新建跨域事实文档时，建议在顶部维护：

```text
type: ops | security | domain | integrations
status: current | provisional | deprecated
owner: human
last_verified: 2026-09-04
verify_by: （高变动事实才设置）
basis: code / observed / approved / external
sources: src/...、tasks/ZP-...、material/...
```

稳定事实不必为了填 `verify_by` 而增加维护负担；过期或存疑内容应在正文明确标注，无法在当前工作中完成核验时再登记后续任务。
