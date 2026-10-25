# KB

`docs/KB/` 承接全局 ADR 与跨域事实，不复制已有的产品、架构或设计正文。

## 本仓库的事实主体

当前事实按领域维护：

- [architecture/](../architecture/INDEX.md)：长期技术边界、职责划分与代码落点（文件名状态标记规则见其 INDEX）
- [product/](../product/INDEX.md)：用户能力与产品定义
- [design/](../design/INDEX.md)：视觉语言、布局与交互规范

本目录只承接上述目录未覆盖的内容：

- [decisions/](./decisions/README.md)：全局性轻量 ADR（架构 / 产品级决策记录）
- 未来如出现 ops、security、domain、integrations 类跨域事实，再按需建子目录

## 维护原则

- 只有稳定结论才进入 KB；探索中的假设放 [tasks](../tasks/README.md) 或 [draft](../draft/README.md)。
- 事实核验、人类裁决与同次更新遵循 [总入口的事实源规则](../README.md#事实源和可信度)，不把实现事实自动提升为产品承诺。
- 普通事实同步不另建任务；跨域核验、批量过期治理或需要独立验收的整理才单独跟进。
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
