ID: ZP-2026-0050
Kind: bug
Title: 聊天工作动作覆盖整轮任务，避免工具间频繁切换
Created: 2026-09-18
Updated: 2026-09-18
Scope: chat-presence

# 聊天工作动作的连续性

## 当前交接摘要

用户确认先试行“正在替你办这件事”的工作表现。代码、长期文档、自动化与浏览器验收均已完成；实现可以试用。首次浏览器连接被自动审批超时拦截，用户明确授权验收并开放权限后，已用 ego-browser 补齐生产聊天组件与 embedded runtime 的视觉验证。本次使用本地事件回放，不请求模型、不执行真实文件操作；用户后续可按实际使用感受继续调整节奏。

## 行为与验收

- [x] 首次真实工具执行进入 working；同一轮的后续工具、工具间推敲和流式文字不重播工作动作，也不切回 thinking / idle。
- [x] execution ID 集合继续实时更新，工具结束不代表聊天整轮完成。可恢复的工具失败可继续工作，由聊天终态决定最终收尾。
- [x] 成功结束只补足当前 working 的 1380 ms 展示预算，然后派发最终表情；工具数量不累加等待。
- [x] 审批等待暂停表现；恢复使用当前轮次的 presence。失败、取消、新轮次、切宠、关闭和 dispose 保留及时清理。
- [x] 普通纯文本聊天仍使用原 thinking 生命周期。
- [x] 在真实聊天舞台观察连续短工具、工具间长思考、提前输出文字、成功收尾与审批 / 取消；按 1100×760、820×620、560×420 记录浏览器结果。

## 调查与实现

完整本机诊断中曾出现 15 ms 与 20 ms 的两次工具调用，间隔 8 ms。原 reducer 对每次工具结束产生退出 working；表现队列逐条等待，工具间 thinking 又会被下次 execution 立即中断。隔离回放曾出现同一毫秒开始和结束 thinking，以及聊天约 1 秒结束但视觉信号约 5.6 秒才清空。

`src/chat/pet-chat-presence-feedback-router.ts` 现在把 working 保留到聊天终态，工具结束仅更新活动 execution 集合；`pet-chat-feedback-presentation.ts` 移除不再需要的工具后 thinking 计时。工作态预算、租赁身份与心跳机制继续复用原路径，没有更改工具执行、权限、素材或翻牌样式。

## 验证证据

- 聊天 / reducer / presentation 聚焦验证：116 项通过。新增 runtime 集成回放覆盖 15 ms、8 ms 间隔、20 ms 两次调用、提前文字、超过心跳间隔的模型暂停，断言工作动画 projection（包含 generation、素材）不变。
- `npm run build` 通过。首次构建发现测试中的 ES2022 `Array.at` 与项目 ES2020 配置不兼容，已改为索引访问。
- 首次全量测试 2440 项通过、1 项 Pi worker 启动等待超时；该文件独立复跑 13 项全部通过。最终 `npm test -- --maxWorkers=2`：231 文件、2441 项全部通过（144.60 秒）。
- `npm run docs:check`、`git diff --check` 通过。用户开放权限后重新运行 `npm run check:submodules`，包含远程核对通过；本任务不修改子模块。

### 2026-09-18 浏览器验收

- ego-browser 先观察正式 `http://127.0.0.1:1420/?view=chat&assistantFixture=running`，再使用临时 `local/qa/working-presence.html` 挂载生产 `mountPetChatApp`、完整生产样式、默认套组素材、embedded runtime、内存会话与注入的 `AssistantClient`。从真实输入框提交消息，responder 注入有 conversation / message identity 的事件，trace 与 DOM 同时观察。
- 连续三次工具耗时约 15 / 20 / 36 ms，间隔 8 / 80 ms，之后输出文字并持续约 101 秒：仅一次 working start，六次续租心跳，始终保持同一工作素材，没有工具间 thinking / idle。成功后接上 happy 表情，表情按原 5 秒生命周期回 idle。
- 先输出“我来处理”再连续三个短工具并立即成功结束：仅一次 working start / end，实测展示 1382 ms，没有随工具数量累积排队或补播思考。
- 等待审批退出 working；点击真实“允许本次任务”按钮后仅恢复一次工作，后续短工具不重播。点击真实“停止回复”后约 5 ms 更新为 idle；在 working 开始 50 ms 后注入聊天失败，约 4 ms 更新为 idle，均跳过最短展示等待。这里的毫秒值是本次语义态测量，翻牌仍按原过渡时间完成；等待审批期间可沿用日常自由活动。
- 1100×760、820×620、560×420 三档文档 clientWidth / scrollWidth 分别为 1100/1100、820/820、560/560；消息区与 composer 分别为 749/749、469/469、536/536。测量时 DPR 分别为 2、1、2。三档无页面横向溢出、缺图；窄窗展开侧栏可观察工作舞台，折叠动画结束后输入区与停止按钮可达，停止按钮位于 x507/y373、32×32，窗口高 420。
- 逐张检查工作、完成表情、审批等待以及窄窗展开 / 折叠截图。截图仅本机临时保留，不入 Git。验收后已关闭 TaskSpace、移除临时页面与脚本、停止独立缓存的 Vite 服务并释放端口。

## 长期结论

- [聊天产品说明](../../product/AI桌宠聊天产品说明.md)：工作表示整段办事过程。
- [聊天运行时事件](../../architecture/ai/ai-chat-runtime-events.done.md)：整轮 presence 与工具事实的区别、单次收尾预算。
- [桌宠 runtime](../../architecture/runtime/pet-runtime.done.md)：working 租赁的聊天入口与终态边界。

## 回滚

仅回退本任务的 presence reducer、presentation 及相应测试 / 文档即可恢复逐工具表现；没有数据迁移或持久设置变更。右键工作入口清理属于独立改动，回滚时保留。

## 收尾

第一版实现与验收完成，长期规则已回填。后续根据用户实际试用反馈评估节奏，无额外验收阻塞。
