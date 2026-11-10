# 制作工具与宿主适配

制作方法决定成品，工具承担执行。`z-pet-tool` 是一种可选作者工具箱，不是桌宠定义、唯一生图入口或运行时依赖。先依据本次任务和 [画风路线](art-style-routes.md) 选择执行能力，再读对应适配：

- [应用内桌宠助理](tools-app.md)：typed app tools、任务状态、包投递、在线安装与激活。
- [本地作者 Agent](tools-local.md)：按任务查具体命令/函数、输入输出与限制，覆盖生图、独立图片处理、包展开、仓库 parser 与安装 CLI。

工具入索引不代表源码随 skill 分发，也不代表每个宿主都能调用。本地 CLI/Python、应用 typed tools 和个人环境适配各有执行边界；优先复用实际已安装工具，不在正文维护另一套实现。

## 当前能力地图

| 执行器或路径 | 已有能力 | 不应声称具备 |
| --- | --- | --- |
| 图像生成/编辑工具 | 按各自契约执行 prompt、参考图和模型选择 | 仅因能生图就支持本路线的多参考、指定模型或相同构图控制 |
| `zpet-hatch` | 可恢复的 prepare / generate / bgremove / qa / package / status；按 [action plan v1](action-plan.md) 生成；输出当前 v3 包；接受 interaction profile v2 | 自动把角色研究编译成 persona/lore，或自动填写作者交付版本 |
| Hatch 默认 `neutral-minimal` | 仅 idle；本地 `--profile xiaoz-human` 显式选择旧 18 槽 preset | 缺计划时强制整套人形动作，或 style 字符串自动选择/编译画风母版 |
| `zpet-generate` | 独立批量原图生成、计划预览与恢复；当前 API/prompt 契约下的模型参数 | 任意 provider、多参考图或自动编译 `--style-route` |
| `bgremove` / `bgremove-pet-export` | 单图/目录 rembg、缩放、PNG/WebP 导出；后者是固定规格简写 | 普通 `bgremove` 支持色键模式，或技术处理成功证明画风/动作正确 |
| `bgremove.chroma` / `core.render_image` | 色键与纯缩放/编码的 Python 函数，详见本地适配 | 已经有对应独立 CLI 或应用内 typed tool |
| `zpet assemble` / `validate` | 已有透明图按图片键或显式 `assets` + `actionGroups` / `actionRoutes` 构包、canonical v3 判定；Hatch 使用共享核心的计划化组装 | authoring-config 接受 Hatch `actionPlan` 或负责生成 prompt / 图片，或旧 v1 命令可以替代 canonical 验收 |
| 主应用 v3 parser / 导入服务 | 按当前 schema 校验图片、refs、groups、routes，并按安装请求写入新套组 | 能从任意研究 JSON 自动编译角色，或从任意外部图片自动推断完整配置 |
| `ops/zpet-to-directory.mjs` | 把已有包展开为作者目录，legacy 输入先转换 | 完整 canonical 校验、自动创建全套创作工程，或自动补齐上下文 |

## 生成链路：先锚 idle，再扩槽位

执行模型不只决定画风落点，也决定这一批要不要修纹理。同一套组按下面的顺序做：

1. **先出 idle。** idle 定住身份、头身比、线条和配色，是其余槽位唯一的锚图。Banana 系（当前 `nano-banana-2.1`）和 GPT 图像系都能出 idle：Banana 一致性最强、不产生鱼鳞纹，但风格落点偏趋同、容易单调；GPT 系表现更丰富，但**必带鱼鳞纹、暗纹**。
2. **idle 先清纹理再当锚。** 走 GPT 的 idle 必须先处理掉鳞纹，再拿它扩展后续槽位。带纹的图当参考图，纹理会随角色一起被复制进每一张。
3. **其余槽位优先用 Banana 扩展。** 同一张干净 idle、同一套 prompt 母版，一致性好且不引入新纹理。只有某槽位明确需要 GPT 的表现力时才切回 GPT。
4. **必须走 GPT 的槽位逐张处理。** 每张生成后单独过去鳞纹，不按批次抽检、不为整批省略。
5. **参考图用白底，目标背景用色键纯色。** 把透明素材合成到白底比合成到纯色更接近角色原本的轮廓；生成时在 prompt 里明确单一均匀的色键背景，再按色键处理。
6. **生成结果按套组画布归一化。** 生成模型常把角色画到贴边、各槽位占比不一致；按同一套组的主体高度占比与居中规则缩放（`zpet normalize` 是默认实现），否则运行时切换会跳动。

去鳞纹的执行工具与验收属于宿主可选适配，见 [本地作者 Agent](tools-local.md)。默认方法是 Real-ESRGAN anime 6B 缩 60% 加 L0 0.001，已知代价是细发丝合并、虹膜层次与柔和渐变压平，必须按原尺寸逐张看，不能只看放大局部。

## 执行选择

Hatch 动作计划能完整表达当前方案时，可使用它；需要多参考、指定执行模型或画风母版时，选择确实支持这些输入的图像工具和构包路径。不能仅将路线名写入 `style` 就宣布画风已应用。

现有包或现有图片续作不必重新走 Hatch。当前包在作者工程内按 v3 契约修改，保留正确动作与引用，再经真实 canonical parser 验证。旧 v1/v2 输入先走明确的离线转换，保留原件与转换报告；普通导入不会代做升级。缺少所需构包能力时说明当前交付阶段，不能绕过 parser 或把 ZIP 压缩成功称为完成交付。

## 验证与恢复

区分任务已创建、图片已生成、QA 通过、包已校验和安装已提交/完成。保留实际 run 或宿主 task 标识，按错误阶段修复；有可恢复输出就复用，不盲目扩大重试。角色与画风审阅按 [成品验收](pet-structure.md) 进行。

工具限制随版本变化。遇到与本页不一致的行为，核对当前安装版本、帮助和返回契约后更新事实；不要从旧文案推断能力，也不要为了维持旧流程把新包降回 v1。
