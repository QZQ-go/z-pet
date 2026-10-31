# 制作工具与宿主适配

制作方法决定成品，工具承担执行。`z-pet-tool` 是一种可选作者工具箱，不是桌宠定义、唯一生图入口或运行时依赖。先依据本次任务和 [画风路线](art-style-routes.md) 选择执行能力，再读对应适配：

- [应用内桌宠助理](tools-app.md)：typed app tools、任务状态、包投递、在线安装与激活。
- [本地作者 Agent](tools-local.md)：已有图像工具、独立工具箱、作者目录、仓库 parser 与安装 CLI。

## 当前能力地图

| 执行器或路径 | 已有能力 | 不应声称具备 |
| --- | --- | --- |
| 图像生成/编辑工具 | 按各自契约执行 prompt、参考图和模型选择 | 仅因能生图就支持本路线的多参考、指定模型或相同构图控制 |
| `zpet-hatch` | 可恢复的 prepare / generate / bgremove / qa / package / status；输出当前 v2 包；接受有界 interaction profile | 任意槽位 profile、任意动作集合、自动把角色研究编译成 persona/lore、自动填好交付版本（当前 metadata.version 为空） |
| Hatch 默认 `single-image-suite` | 18 个固定图像槽位，其中 17 个 required active、1 个 optional gallery；profile 调整路由 | profile 禁用状态后对应素材不生成，或 style 字符串自动选择/编译画风母版 |
| `z-pet-tool` 图片处理命令 | 背景移除、缩放、PNG/WebP 导出等独立步骤 | 一次技术 QA 能证明角色、画风和动作语义正确 |
| 旧 `zpet` creator CLI | 当前仍是 v1 的 package / validate / preview 等路径 | 它能构建或校验当前 v2；不能把它当作 Hatch v2 的末端验收器 |
| 主应用 v2 parser / 导入服务 | 按当前 schema 校验图片、refs、groups、routes，并按安装请求写入新套组 | 能从任意研究 JSON 自动编译角色，或从任意外部图片自动推断完整配置 |

## 执行选择

固定 Hatch 产线能完整表达当前方案时，可使用它；需要多参考、指定执行模型、画风母版或自定义素材集合时，选择确实支持这些输入的图像工具和构包路径。不能仅将路线名写入 `style` 就宣布画风已应用。

现有包或现有图片续作不必重新走 Hatch。已有 v2 包优先在作者工程内按现有契约修改，保留正确动作与引用，再经真实 v2 parser 验证。缺少通用外部素材 v2 构包能力时，应明确当前只能交付到哪一步，不能绕过 parser 或把 ZIP 压缩成功称为完成交付。

## 验证与恢复

区分任务已创建、图片已生成、QA 通过、包已校验和安装已提交/完成。保留实际 run 或宿主 task 标识，按错误阶段修复；有可恢复输出就复用，不盲目扩大重试。角色与画风审阅按 [成品验收](pet-structure.md) 进行。

工具限制随版本变化。遇到与本页不一致的行为，核对当前安装版本、帮助和返回契约后更新事实；不要从旧文案推断能力，也不要为了维持旧流程把新包降回 v1。
