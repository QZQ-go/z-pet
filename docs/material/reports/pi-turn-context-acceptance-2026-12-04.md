# Pi 逐轮上下文与工具能力验收

2026-12-04 在 macOS arm64 上运行 Pi SDK 1.5.2 与锁定的 Node 24.22.3。测试在临时目录创建 Pi JSONL，使用合成模型流、附件和工具结果；无需用户配置、凭据或网络。命令输出模型输入 SHA-256、上下文哨兵、完整工具名和模型调用计数。 [验收脚本](../../../ops/pi/session-spike/turn-context.mjs)

```sh
npm ci --prefix ops/pi/session-spike --ignore-scripts
src-tauri/binaries/zpet-node-aarch64-apple-darwin ops/pi/session-spike/turn-context.mjs
```

| 首轮 → 次轮 | 次轮启动方式 | 工具数 | 模型调用 |
| --- | --- | ---: | ---: |
| 快捷 → 完整 | 同进程、同一 SessionManager | 14 → 45 | 2 + 2 |
| 快捷 → 完整 | 新进程打开同一 Pi 会话 | 14 → 45 | 2 + 2 |
| 完整 → 快捷 | 同进程、同一 SessionManager | 45 → 14 | 2 + 2 |
| 完整 → 快捷 | 新进程打开同一 Pi 会话 | 45 → 14 | 2 + 2 |

同一方向的热、冷结果逐次比较模型输入哈希，四次均一致。每次模型调用只有一份当轮 system 上下文，哨兵覆盖人格称呼、私人记忆和角色知识。选中 Skill 随完整聊天注入，切到快捷输入时消失。次轮改用不同模型与合成凭据，并带一张图片。首轮工具结果在次轮恰好出现一次，旧 system 块及其测试工具声明不会进入模型调用。合成 broker 在次轮首次模型调用后接到一次写请求并等待，返回 `permission-denied` 后才发起次轮第二次模型调用。Pi JSONL 写入真实用户消息、助手消息和工具结果，临时上下文哨兵与合成凭据均未写入。

基础工具实收 `read`、`write`、`edit`、`bash`、`grep`、`find`、`ls`、`list_directory`、`search_text`、`read_text_file`、`create_text_file`、`update_text_file`、`web_search`。首轮另有 `analyze_image`，次轮改为 `view_image`。完整聊天额外声明 `web_fetch`、`exec_start`、`write_stdin`、`image_import`、`image_crop` 和全部 26 个应用工具，脚本逐一对照实收名称。 [应用工具清单](../../architecture/ai/companion-assistant-workspace.done.md#应用工具与桌宠包导入)

压缩后使用同一 Pi 会话，保留压缩摘要和当前上下文，模型调用一次。切宠使用另一 Pi 会话，模型调用一次，未见原套组的人格、私人块、摘要或工具结果。上下文超限样例返回 `context-over-limit`，调用模型零次。

原生运输层专测对八个未授予的调用返回 `unsupported-capability`，阶段为 `worker-protocol`。覆盖快捷轮次的应用、进程、网页抓取及图片素材工具、缺少独立路线的两种图片工具和内部轮次的文件及桌宠动作工具。审批的等待及恢复在合成模型流中检查，原生拒绝另由 Rust 工具运输测试检查。 [原生断言](../../../src-tauri/src/commands/ai/pi_transport/tests.rs)

四路对照通过同一生产 Pi 执行函数及试验目录中的 SessionManager 运行。热路径复用 SessionManager，每轮仍创建 Core Agent。应用持有热 worker、Pi 持久化接线与真实 WebView 接手分别随 .2、.4 和 .5 交付，双平台验收见 .7。
