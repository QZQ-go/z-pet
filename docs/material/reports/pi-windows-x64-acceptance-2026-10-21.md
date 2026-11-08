# Pi 收敛 Windows x64 本机验收

日期：2026-10-21。仓库提交：`8454a205`（`dev`）。范围：ZP-2026-0129 当前 Windows x64 `z-pet-ci` NSIS 工件与随包 Pi 运行时。

## 安装包与运行时

在 Intel Core Ultra 5 225H / Windows x64 本机按 `ops/gitea-runner/README.md` 构建当前源码的隔离身份安装包：

```powershell
npm run tauri:build -- --bundles nsis --ci --config ops/pi/tauri.windows-ci.conf.json
node ops/pi/check-installed-runtime-windows.mjs --bundle-dir "$PWD/src-tauri/target/release/bundle/nsis"
```

Tauri 输出目标为 x64，生成 `z-pet-ci_0.1.0_x64-setup.exe`；安装器内 Pi manifest 声明 36 个分发包，私有 Node 为 24.21.0。安装器构建在 NSIS 完成后因本机未设置 `TAURI_SIGNING_PRIVATE_KEY` 而以非零状态退出，故本次不验收更新签名或发行签名；生成的 NSIS 工件仍由本机安装脚本实际安装和运行。

仓库 Windows 安装验收脚本全部通过：

- 带空格路径静默安装、Pi 资源长度与 SHA-256、随包 Node 精确版本。
- 系统 PATH 不含 Node 时，安装后的应用 `--check-pi-runtime` 完成真实 worker 握手；桌宠运行期间再次自检也通过。
- 隐藏桌宠后的第二次启动恢复原窗口；四个并发冷启动最终只保留一个实例。
- NSIS 静默卸载移除程序、Node、Pi 资源和卸载注册。

脚本为 `ops/pi/check-installed-runtime-windows.mjs`，只使用 `com.qzq.zpet.ci` 安装身份和临时 profile；运行结束时通过同步卸载并清理该临时数据。没有安装或修改正式 `z-pet` 应用。

## 真实 provider 请求

随后通过 Rust live integration test，使用上述构建生成的 Windows `zpet-node.exe`、`src-tauri/resources/pi` 及 Windows 用户现有的一条 OpenCode Go connection credential 发起固定短文本请求。第一个 `deepseek-flash` 请求收到脱敏错误 `invalid-credential`（HTTP 401）；测试立即终止，因此未发送后续 `kimi-k3` 流式请求或 `deepseek-flash` 非流式请求。测试输出不含凭据值，Pi 详细正文诊断已关闭，也没有重试。

因此，Windows x64 NSIS 安装、WebView 启动、随包运行时和单实例验收已通过；本机保存的 OpenCode Go 凭据未被 provider 接受，**Windows 上的真实 provider 成功回执仍待使用有效凭据补验**。此次 live 请求由 Rust 测试 harness 调用新构建的 worker / Node 资源，不是从已安装 WebView 内发送；报告不把它描述成已安装应用的 provider 回执。官方 Anthropic 账号端点仍按任务中既有决定暂缓。

## 认证与 VPN 路径复核

随后使用本机同一条已保存凭据，以官方 Go 模型 `kimi-k3`、单 token 输出上限、固定短 prompt、`x-opencode-session: z-pet` 和 `z-pet/0.1.0` User-Agent，分别直连及显式经 `http://127.0.0.1:7890` 请求同一 Chat Completions endpoint。两条路径都返回 HTTP 401；只记录状态码，不读取或记录响应正文、密钥。无凭据 `/models` 请求在直连和代理下也都返回 HTTP 200，TLS 校验通过。因此目前证据表明代理不是这次 401 的原因，且使用官方模型后结果相同；本机保存凭据仍未获 OpenCode Go 接受。

另经 mymac 上已登录的 ego 浏览器只读检查 OpenCode 控制台：Go 订阅仍在有效期内，页面显示 rolling / weekly / monthly 用量分别为 2% / 16% / 66%，另有 $14.38 可用 credits；页面提醒需在 2026-11-01 前重新授权 Alipay。此控制台状态不能证明本机保存的 API credential 本身有效。复核请求仅比较网络路径，未重试原 harness，也未触碰凭据设置。

## OpenCode Go 续验

按 Go 控制台当前 API 合约重试后，确认旧 `https://opencode.ai/zen/go/v1` 已停用：新建且限定 Default Go workspace 的临时 Models Request key 请求旧路由收到 HTTP 410。官方当前 Go Chat Completions 根路径为 `https://opencode.ai/inference/go/openai/v1`；同一临时 key 经 Windows x64 构建产物内的 `zpet-node.exe` 与生产 `src-tauri/resources/pi/worker.mjs`，以 `servicePresetId: opencode-go`、`kimi-k3`、128 输出 token 上限发送一条固定短 prompt，收到非空 `OK` 回复、唯一 `completed` 终态、进程 exit 0。worker 报告 Pi SDK 1.3.0 与 Node 24.21.0，与安装包资源一致；请求使用 Go 订阅端点并附 `x-opencode-session`，没有访问 Console 按量 `/inference/openai/v1`。

结合旧保存 key 的 HTTP 401（直连与 127.0.0.1:7890 代理相同）、新临时 key 对旧 endpoint 的 HTTP 410、以及新 key + 新 Go endpoint 的 worker 成功，可以确认旧地址已退役，且原本保存的凭据当前不被 Go 接受；401 本身无法区分凭据过期、撤销或类型不匹配。没有证据表明 VPN 造成这次认证失败。控制台展示的 $14.38 是 Console 按量 credits；Go 额外用量开关保持关闭，因此不把本次 Go 订阅请求记为 PAYG/Zen 钱包扣费，也不能从 credits 展示推断请求实际消耗来源。

临时 key 仅经 mymac 已登录 Ego 页面、loopback SSH 转发和 Windows 进程 stdin 在内存中传递，没有写入文件、日志、命令参数或环境变量；完成后已在控制台撤销。Windows 测试没有改写用户应用配置或永久凭据。此项验收证明 Windows x64 随包 Pi worker 能通过当前 Go 订阅 API 完成真实文本请求；请求由 worker harness 发起，不是已安装 WebView 内的聊天，因此不扩大为 UI 端到端 provider 回执。旧地址自动迁移、Go 默认模型 / 目录更新和本机设置回归由仓库代码测试覆盖。
