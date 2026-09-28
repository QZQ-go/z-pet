# 开源发行 Release Checklist

> 维护人：qzq
> 最后更新：2026-09-28（ZP-2026-0093：新增 AI 模型配置发行 E2E 硬门禁与发布前检查清单）
> 适用范围：任何面向公开渠道的 z-pet 发行（tag、安装包、Release 发布）

## 硬门禁（任何一项失败都不得发行）

1. **AI 模型配置发行 E2E（ZP-2026-0093）**：

   ```bash
   npm run ops:ai-release-e2e
   ```

   - 在隔离 identifier（`com.qzq.zpet.e2e`）+ 隔离 HOME 下，结合仅监听 `127.0.0.1` 的 loopback provider fixture（动态端口，无真实网络 / Key / 账单）运行六组动作：`fresh → configure → restart → cross-window → backup → cleanup`。
   - 任何动作内的检查失败、编排层 fixture / secret 断言失败，脚本以非零码退出并输出 `release gate must block`；此时不得打 tag、不得发布安装包。
   - 通过后把脱敏报告（`local/e2e/ai-release-e2e/<timestamp>/report.md`）的关键结论摘录进发布说明草稿：平台、版本 / commit、入口命令、通过的动作与检查数、未覆盖平台与剩余风险。报告与截图不入 Git。
   - 覆盖矩阵与边界见 [ZP-2026-0093](../tasks/verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md)；fixture 行为契约见 `ops/ai-loopback-provider-fixture.mjs` 与其测试。

2. **既有持久化门禁**：

   ```bash
   npm run ops:ai-persistence-e2e   # 保存 → 冷重启读回（ZP-2026-0084）
   npm run ops:preferences-e2e     # preferences 隔离 canonical（ZP-2026-0069）
   ```

3. **仓库通用门禁**：

   ```bash
   npm test
   npm run build
   npm run docs:check
   npm run check:submodules
   ```

   Rust 侧按变更范围补 `cargo test --lib`（发行前至少在打包目标平台各跑一次）。

## 真实 Provider 补充验收（可选，不能替代门禁）

真实账号只作为显式补充证据：由维护者手工在真实安装包上完成一次「保存 Key → 重启 → 首条消息」与一次「错误 Key → 修复」。不得把真实账号结果记录为密钥、正文或截图；provider 波动 / 限流导致的失败记录为「未验证」，不得用 loopback 结果冒充。

## 报告要求

- 每次发行保留一份脱敏 E2E 报告（本地 `local/`，不入库），发布说明只引用结论摘要。
- 报告必须记录：平台与架构、应用版本 / commit、入口命令、各动作状态、失败恢复路径、未覆盖平台 / 场景与剩余风险。
- 任何 P0 场景失败：先修复再重跑全量门禁；不允许以单项重跑通过替代全量。

## 当前已知边界（发布说明需如实声明）

- 发行 E2E 目前仅 macOS（AppLocalData 布局与权限路径）；Windows / Linux 桌面链路未在本门禁覆盖。
- DComp 渲染模式按仓库约定不作为默认发行门禁。
- 安装器级安装 → 卸载 → 重装链路未纳入本门禁（使用 debug 二进制 + 隔离 identifier）。
- 聊天窗口 GUI 级键盘输入自动化未纳入（消息经真实 native streaming 命令发送）。
- 持久化加载超时 / 凭据文件权限失败 / 磁盘写入失败的实机注入由单元与 bootstrap 测试覆盖，未在桌面 E2E 注入。
