# Z-Pet 图片读取 DeepSeek 官方端点验收（2026-11-02）

## 范围

本报告记录 ZP-2026-0159 的真实 provider 验收。端点与可用账号来源为用户指定的 Obsidian 笔记 `DeepSeek官方API.md` 及其链接的个人 key 笔记；API Key 没有复制进仓库或报告。请求只使用本测试生成的合成 PNG。

| 项目 | 值 |
| --- | --- |
| Provider endpoint | `https://api.deepseek.com` |
| 视觉路线 | `deepseek-flash`，OpenAI Chat Completions |
| 文本主模型 | `deepseek-v4-pro`，OpenAI Chat Completions |
| 测试主机 | macOS Apple Silicon (`Darwin 27.2.0 arm64`) |
| 测试日期 | 2026-11-02 |
| Acceptance | 3 passed，0 failed |

## 方法与结果

命令运行在 `src-tauri/`，通过 `ZPET_0159_REAL_PROVIDER_KEY` 将用户 key 交给测试进程。测试各自建立隔离 HOME，并把 key 写入权限受限的临时凭据文件；生产原生凭据解析器再读取该文件。测试结束会移除临时目录。仓库、持久化日志和本报告不含 key。

```text
cargo test --lib real_vision_provider -- --ignored --test-threads=1
3 passed; 0 failed; 0 ignored; finished in 12.96s
```

三条验收均在生产代码路径上运行：

- `analyze_image_against_a_real_vision_provider`：文本主模型触发 `analyze_image` 后，原生视觉子请求通过凭据边界向 `deepseek-flash` 发送图片与问题。回答包含只存在于图片中的随机四位数字、红色圆形和蓝色方形；操作记录只有有限元数据，没有图片 base64。
- `view_image_against_a_real_vision_provider`：使用生产 `stream_impl`，`deepseek-flash` 自主调用 `view_image`。临时诊断中的两条 provider 请求被断言为同一模型：第一轮声明图片工具，第二轮含有 Pi 的真实图片内容投影；最终回答通过图内随机数字和颜色断言。
- `text_main_model_delegates_to_a_real_vision_provider`：生产 `stream_impl` 的三条请求身份顺序被断言为 `deepseek-v4-pro` → `deepseek-flash` → `deepseek-v4-pro`。只有视觉子请求含真实图片内容，子请求没有工具；主模型后续只收到 `analyzed` 文本，并通过同一组图内事实断言。

合成图以 PNG 写入 `验收 样本.png`（中文及空格路径），尺寸 600×400。四位数字按测试运行时随机生成，仅绘制在图像中，不进入文件名或提问；另外绘制左上红圆和右下蓝方。每条路线都验证文件字节在调用后未变化。模型、工具顺序与图片内容标记在测试运行时从脱敏诊断里断言；原始诊断在临时测试目录内消费后删除，没有作为永久报文归档。

## 限制

本轮真实 provider 验收仅覆盖 DeepSeek 的两种模型和 OpenAI Chat Completions 投影。token usage 与实际费用保持 unknown：Pi worker 协议没有 usage 帧，不能把缺失记为零。只测试了 macOS 主机上的 provider 调用；桌面聊天 UI 的两平台隔离 WebView 证据由 ZP-2026-0159 单独记录，Windows x64 见 [WebView 验收报告](./pi-image-reading-windows-webview-acceptance-2026-11-02.md)，不能由这些 provider 测试代替。交互式系统文件选择器不在本次 provider 或 WebView fixture 的覆盖范围。真实 provider 请求会产生少量服务用量。
