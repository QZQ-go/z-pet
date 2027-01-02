# 受控更新测试通道

> 维护人：qzq
> 建立：2026-10-30（ZP-2026-0112）
> 最后更新：2027-01-03（ZP-2027-0006 增加桌宠与控制台的提醒验收路径）
> 上次更新：2026-12-05（ZP-2026-0190：正式版本资产改由京东云 OSS 承载，清单仍在静态目录；回填 Gitea 承载资产的表述）
> 上次更新：2026-11-29（部署参数与公开验收说明拆分）
> 关联验收：2026-11-23 Windows 正式安装版故障验收
> 上次更新：2026-11-02（ZP-2026-0161：明确 Gitea 承载版本资产、静态目录承载清单；新增外部资产基址发布与 stable 严格规则）
> 适用范围：应用内更新的真实链路验收，不含正式发布决策

## 清单与资产分开放

Gitea 1.27.3 可公开提供固定 tag 的资产，但缺少 GitHub 的 `releases/latest/download/<asset>` 路由；京东云 OSS 同样只有对象，没有“最新版”路由。所以清单与资产始终分开：客户端从静态站点的清单发现新版，包从版本资产源下载。2026-12-05（[ZP-2026-0190](../tasks/done/ZP-2026-0190-oss-release-assets-and-gitea-release-retirement.md)）起版本资产在京东云 OSS，Gitea 发行仓不再承担发行。

| 用途 | 地址 |
| --- | --- |
| 正式清单 | 客户端配置的 HTTPS endpoint。见 [Tauri 配置](../../src-tauri/tauri.conf.json) |
| 正式版本资产 | 京东云 OSS bucket `z-pet-releases` 的 `v<version>/<文件名>`，公开地址由 `ops/release/release-plan.mjs` 的 `assetUrl` 统一推导，默认 Bucket 域名 `https://z-pet-releases.s3.cn-north-1.jdcloud-oss.com` |
| 测试通道示例 | `https://updates.example.com/z-pet-updates/test/<channel-secret>/latest.json` |

维护者为每个受控通道选择随机的 32 位十六进制路径段。包含实际 URL 的本机构建配置放在已被 Git 忽略的 `local/release/test-channel.config.json`。

## 服务器布局

测试清单和资产由 HTTPS 静态目录提供。示例将测试路径映射到独立目录，每个通道对应一个以随机段命名的子目录。

```nginx
location /z-pet-updates/test/ {
    alias /srv/zpet-test-feeds/;
    autoindex off;
    add_header Cache-Control "no-store" always;
    add_header X-Content-Type-Options "nosniff" always;
}
```

`no-store` 避免客户端复用旧 `latest.json`。关闭目录列表，真实测试通道的访问控制按维护者的部署环境配置。

## 版本号规则

测试包用**下一个补丁版本的 prerelease**：从已安装的 `0.2.1` 起测，目标包写 `0.2.2-test.1`。

- 不能用 `0.2.1-test.1`：semver 里它比 `0.2.1` 低，客户端只接受严格更高的版本，更新永远不会被提供。
- `0.2.2` 的版本高于 `0.2.2-test.1`。测试包仍会查询构建时指定的测试通道，验收后通过安装正式包恢复正式更新源。

## 出测试包

通过构建期覆盖设置测试包的 `plugins.updater.endpoints`，测试站点须使用受客户端信任的 HTTPS 证书。

```bash
mkdir -p local/release
cp ops/release/channels/test.example.json local/release/test-channel.config.json
# 在本机副本中将 endpoint 替换为实际通道的 HTTPS latest.json 地址
npm run tauri -- build --bundles app --config local/release/test-channel.config.json
```

目标是 `src-tauri/target/release/bundle/macos/z-pet.app.tar.gz` 与 `.sig`。本次构建的版本号取自 `package.json` / `Cargo.toml` / `tauri.conf.json`，要出更高版本时三处一起改（`Cargo.lock` 里的 `z-pet` 版本同步）。

基线包只需构建一次：装上一个带测试通道 endpoints 的包，之后每一轮换目标版本即可，不必再动基线。

## 发布到通道

先将通道目录的 HTTPS URL 设为 `ZPET_TEST_FEED_BASE_URL`。执行上传时，还需设置 `ZPET_TEST_FEED_SSH` 为 SSH 目标，`ZPET_TEST_FEED_REMOTE_DIR` 为对应的远端绝对目录。

```bash
# dry run 校验产物并生成清单与 SHA256SUMS
npm run release:publish-channel -- \
  --channel test \
  --version 0.2.2-test.1 \
  --current-version 0.2.1 \
  --artifact-dir src-tauri/target/release/bundle/macos \
  --allow-partial-platforms \
  --feed-base-url "${ZPET_TEST_FEED_BASE_URL:?}" \
  --staging-dir local/release/staging/test

# 确认产物和目标目录后上传
npm run release:publish-channel -- \
  --channel test \
  --version 0.2.2-test.1 \
  --current-version 0.2.1 \
  --artifact-dir src-tauri/target/release/bundle/macos \
  --allow-partial-platforms \
  --feed-base-url "${ZPET_TEST_FEED_BASE_URL:?}" \
  --staging-dir local/release/staging/test \
  --ssh "${ZPET_TEST_FEED_SSH:?}" \
  --remote-dir "${ZPET_TEST_FEED_REMOTE_DIR:?}" \
  --verify-url "${ZPET_TEST_FEED_BASE_URL%/}/latest.json" \
  --apply
```

脚本行为与门禁：

- 默认 dry run；只有显式 `--apply --ssh <host> --remote-dir <dir>` 才写服务器。
- 上传使用 OpenSSH `scp`，可从 Windows、macOS 或 Linux 执行，不依赖本机 `rsync`。apply 会把资产、签名和清单先传到 feed 目录内权限为 `0700` 的随机临时目录。
- 远端先用 `sha256sum -c` 校验全部资产并校验清单，再检查同名版本资产；若已有资产哈希不同则拒绝发布，同名且哈希一致时复用。
- 校验通过后，资产以同文件系统硬链接写入 live 目录，避免覆盖已有内容；随后通过临时文件 + `mv` 原子替换 `latest.json`。清单始终最后发布，客户端不会看到指向尚未完整上传资产的新版本。临时目录在成功或失败后清理。
- 拿到远端发布锁后先读 live 清单的 `version`：给出 `--current-version` 时必须与之一致，否则停止。并发发布或旧计划重跑因此不会把公告倒退，也不会覆盖别人刚推进的版本。
- `--remote-dir` 必须是无 shell 元字符的绝对 POSIX 路径，`--ssh` 必须是主机别名或 `user@host`；输出会隐藏测试通道随机段。HTTPS 回读仍可通过 `--verify-url` 确认清单版本。
- 每个平台必须恰好一个产物；同平台出现两个包时报错，不猜版本。
- 拒绝 MSI、空签名、以及签名里的 `version:` 与公告版本不一致。
- `--current-version` 给出时，公告版本必须严格更高，否则阻断——避免发布一个"更新了但什么也没发生"的通道。
- 产物按 `z-pet_<version>_aarch64.app.tar.gz` / `z-pet_<version>_x64-setup.exe` 规范化（tauri 原始产物名不含版本号）。
- 正式通道不接受单平台，也不接受 prerelease：`--allow-partial-platforms` 只对 test 通道有效。
- `--asset-base-url <url>` 让清单里的包 URL 指向另一个静态不可变资产目录，清单本身仍发布到 `--feed-base-url`。省略时两者相同，测试通道行为不变。正式资产不走这个参数：发布计划里的 OSS 来源按 `<assetBaseUrl>/v<version>/<文件名>` 推导地址（`release-plan.mjs` 的 `assetUrl`），`publish-release.mjs` 把资产源返回的地址直接写进清单；Gitea 来源同理使用 API 逐个返回的下载地址。
- 正式发行走发布计划与 `npm run release:publish-release`，它把资产写入版本资产源、匿名验收、下载页索引和本通道的原子清单替换串成一条链路；本节的 `release:publish-channel` 仍然是受控测试包和静态资产场景的入口。OSS 来源只允许出现在 stable 通道：受控测试包不进公开发行 bucket。

## 验收

```bash
curl -fsS "${ZPET_TEST_FEED_BASE_URL%/}/latest.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version))'
```

在两平台分别使用已接入提醒功能、指向测试通道的基线包，记录源版本、目标版本和各入口实际表现。

1. 只启动桌宠，保持控制台关闭。自动检查开启时约 30 秒首检，空闲后短条出现，系统图标显示未读点。收起短条并重启基线包，复查同版应只保留系统未读点。再次推进一个测试补丁版本，确认新的短条能出现。
2. 分别从桌宠、macOS 菜单栏或 Windows 托盘和控制台侧栏打开详情，检查已有控制台最小化、正在启动和有未保存草稿的情况。确认查看后未读点消失，点「稍后」仍能找回版本。模拟后台断网复查，已有版本和下载入口应保留。
3. 在「高级 → 关于」关闭自动检查并重启，确认没有启动检查。通过系统菜单或「高级」手动检查，结果应在控制台显示。重新开启自动检查后确认延迟首检恢复。
4. 下载中关闭并重开控制台核对进度。下载验签完成后等待用户选择「重启更新」，忙时确认可暂缓并重试。更新后复核版本与 app local data。

- 下载不自动退出、`app-update-installed.json` 与进程启动时间一致、`ai-settings.json` / `state/` / `chat/` / `skills/` 逐文件哈希不变，是数据连续性的判定方式。
- Windows 侧在同一通道做首次安装、应用内更新与重启；它不再需要本地 HTTPS feed，这是本通道的主要目的。

## 故障注入

正式安装包也可通过进程级回环代理做故障演练。Windows `0.2.3` 的坏清单、下载 404 和持续低速实测见 [ZP-2026-0161 验收记录](../tasks/done/ZP-2026-0161-gitea-first-release-distribution.md#windows-正式安装版故障补验2026-11-22-至-11-23utc8)。

可在测试通道给资产下载临时设置低于 128 KiB/s 的服务端限速，核对持续低速提示与重试，再撤销测试配置。清单不可达可在隔离通道暂时移走 `latest.json` 复现。单源不可达应报错并允许手动重试。切源路径应在配置了两条 endpoint 的验收包中验证。

## 回滚与清理

- 改动服务配置前保留备份。停用测试通道时，移除该通道的配置并验证服务重载成功，再清理其独立目录。
- 通道里的包可以随时替换；只要 `latest.json` 的版本不降低，已安装的测试包不会因此降级（客户端只接受更高版本）。
- 已推进的正式清单需要撤回时，在锁内核对远端版本与清单 hash 仍等于待撤回版本后恢复上一份清单；已经升级的用户不会因此降级，修复要靠更高的补丁版本。

## 边界

- 测试通道不是第二套发布流程：正式 Release 仍由维护者手工决定，`stable` 目录只由发布脚本写入。
- 通道内容对持有 URL 的人可读，不放内部资料、日志或私钥；测试包仍是已签名产物，不会影响正式用户。
- 不提供应用内通道切换，也不接受用户输入 endpoint；测试包靠构建期 `--config` 指向通道。
