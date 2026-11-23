# 受控更新测试通道（qzq.zone 静态 feed）

> 维护人：qzq
> 建立：2026-10-30（ZP-2026-0112）
> 最后更新：2026-11-23（关联 Windows 正式安装版故障验收）
> 上次更新：2026-11-02（ZP-2026-0161：明确 Gitea 承载版本资产、静态目录承载清单；新增外部资产基址发布与 stable 严格规则）
> 适用范围：应用内更新的真实链路验收，不含正式发布决策

## 为什么清单不走 Gitea Release

Gitea 1.27.3 没有实现 GitHub 的 `releases/latest/download/<asset>` 路由，因此 z-pet 的更新清单不放在 Gitea Release。这不影响 Gitea 承载**版本资产**：公开仓的固定 tag 资产地址可匿名下载（2026-10-30 实测固定 tag 返回 200），首发就是「静态清单 + Gitea 版本资产」的组合。源码仓 `QZQ/z-pet` 仍是私有仓，不能作为资产来源；发行资产放在单独公开的发行仓，由发布计划指定。

| 用途 | 地址 |
| --- | --- |
| 正式清单（唯一 endpoint） | `https://qzq.zone/z-pet-updates/stable/latest.json`（本机 nginx 静态目录） |
| 正式版本资产 | 公开 Gitea 发行仓的固定 tag Release 附件（URL 由 API 返回） |
| 测试通道 | `https://qzq.zone/z-pet-updates/test/<channel-secret>/latest.json` |

`stable` 与 `test` 是同一套 nginx location 下的两个子目录，只是内容不同。`<channel-secret>` 是 32 位随机十六进制串，**不写入仓库**；它记录在维护者本机的 `local/release/test-channel.config.json`（`local/` 已被 git 忽略），也可在服务器 `ls /var/www/z-pet-updates/test/` 查到。

## 服务器布局

主机 `jdcloud`（`qzq.zone` → 117.72.92.98，nginx 1.18.0，Let's Encrypt 真实证书）：

```
/var/www/z-pet-updates/
  robots.txt                      # Disallow: /z-pet-updates/
  stable/                         # 正式清单与资产（发布时由脚本写入）
  test/<channel-secret>/          # 受控测试清单与资产
```

nginx 片段在 `/etc/nginx/conf.d/z-pet-updates-location.inc`，由 `/etc/nginx/conf.d/qzq.zone.conf` 的 server 块 include：

```nginx
location /z-pet-updates/ {
    alias /var/www/z-pet-updates/;
    autoindex off;
    add_header Cache-Control "no-store" always;
    add_header X-Content-Type-Options "nosniff" always;
}
```

`no-store` 是必须的：`latest.json` 一旦被缓存，客户端会拿着旧清单去下载已经替换掉的资产。目录列表关闭，避免通道内容被枚举。

## 版本号规则

测试包用**下一个补丁版本的 prerelease**：从已安装的 `0.2.1` 起测，目标包写 `0.2.2-test.1`。

- 不能用 `0.2.1-test.1`：semver 里它比 `0.2.1` 低，客户端只接受严格更高的版本，更新永远不会被提供。
- 正式 `0.2.2` 发布后，`0.2.2-test.1` 的测试包会自动看到更高的正式版本，不需要额外收尾。

## 出测试包

测试包与正式包的唯一差异是 `plugins.updater.endpoints`。**不要**开启 `dangerousAcceptInvalidCerts`——qzq.zone 用的是真实证书，这正是相对本地 feed 的主要收益。

```bash
cp ops/release/channels/test.example.json local/release/test-channel.config.json
# 把 <channel-secret> 换成真实路径段后构建
npm run tauri -- build --bundles app --config local/release/test-channel.config.json
```

目标是 `src-tauri/target/release/bundle/macos/z-pet.app.tar.gz` 与 `.sig`。本次构建的版本号取自 `package.json` / `Cargo.toml` / `tauri.conf.json`，要出更高版本时三处一起改（`Cargo.lock` 里的 `z-pet` 版本同步）。

基线包只需构建一次：装上一个带测试通道 endpoints 的包，之后每一轮换目标版本即可，不必再动基线。

## 发布到通道

```bash
# 先 dry run：规范化命名、校验签名结构、生成清单与 SHA256SUMS，不上传
npm run release:publish-channel -- \
  --channel test \
  --version 0.2.2-test.1 \
  --current-version 0.2.1 \
  --artifact-dir src-tauri/target/release/bundle/macos \
  --feed-base-url https://qzq.zone/z-pet-updates/test/<channel-secret> \
  --staging-dir local/release/staging/test

# 确认输出后上传（SCP 到远端临时目录、校验哈希、最后原子发布清单）
npm run release:publish-channel -- \
  --channel test \
  --version 0.2.2-test.1 \
  --current-version 0.2.1 \
  --artifact-dir src-tauri/target/release/bundle/macos \
  --feed-base-url https://qzq.zone/z-pet-updates/test/<channel-secret> \
  --staging-dir local/release/staging/test \
  --ssh jdcloud --remote-dir /var/www/z-pet-updates/test/<channel-secret> \
  --verify-url https://qzq.zone/z-pet-updates/test/<channel-secret>/latest.json \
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
- `--asset-base-url <url>` 让清单里的包 URL 指向另一个静态不可变资产目录，清单本身仍发布到 `--feed-base-url`。省略时两者相同，测试通道行为不变。首发的 Gitea Release 资产不走这个参数：Gitea 1.27 通过 `/attachments/<uuid>` 提供附件，地址随部署形态变化，所以 `publish-release.mjs` 把 API 逐个返回的下载地址直接写进清单。
- 正式首发走发布计划与 `npm run release:publish-release`，它把 Gitea Release 发布、匿名验收和本通道的原子清单替换串成一条链路；本节的 `release:publish-channel` 仍然是受控测试包和静态资产场景的入口。

## 验收

```bash
curl -fsS https://qzq.zone/z-pet-updates/test/<channel-secret>/latest.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version))'
```

应用内路径：装上带测试通道 endpoints 的基线包 → 高级 → 关于 → 检查更新 → 下载 → 重启更新 → 复核版本与 app local data。

- 下载不自动退出、`app-update-installed.json` 与进程启动时间一致、`ai-settings.json` / `state/` / `chat/` / `skills/` 逐文件哈希不变，是数据连续性的判定方式。
- Windows 侧在同一通道做首次安装、应用内更新与重启；它不再需要本地 HTTPS feed，这是本通道的主要目的。

## 故障注入

正式安装包也可通过进程级回环代理做故障演练。Windows `0.2.3` 的坏清单、下载 404 和持续低速实测见 [ZP-2026-0161 验收记录](../tasks/done/ZP-2026-0161-gitea-first-release-distribution.md#windows-正式安装版故障补验2026-11-22-至-11-23utc8)。

受控测试通道也可在测试服务上限速进行演练：

```bash
# 在服务器上临时限速该 location（约 40 KiB/s，低于 128 KiB/s 阈值）
sudo sed -i 's#alias /var/www/z-pet-updates/;#alias /var/www/z-pet-updates/; limit_rate 40k;#' /etc/nginx/conf.d/z-pet-updates-location.inc
sudo nginx -t && systemctl reload nginx
# 演练结束后删掉 limit_rate 并再次 reload
```

清单不可达：临时把 `latest.json` 改名即可。注意首期正式配置与测试通道都只有一条 endpoint：单源不可达时应报错并可手动重试，不应循环切自己。切源路径（最多一次、身份必须匹配）仍需用本地双 feed 或构建期双 endpoint 的验收包验证；GitHub 接入后再补双源故障注入。

## 回滚与清理

- nginx 改动前的配置备份在 `/root/deploy/backups/nginx-z-pet-feed-<timestamp>/qzq.zone.conf`。
- 撤销整个通道：删除 include 行与 `/etc/nginx/conf.d/z-pet-updates-location.inc`，`nginx -t && systemctl reload nginx`，再删除 `/var/www/z-pet-updates/`。
- 通道里的包可以随时替换；只要 `latest.json` 的版本不降低，已安装的测试包不会因此降级（客户端只接受更高版本）。
- 已推进的正式清单需要撤回时，在锁内核对远端版本与清单 hash 仍等于待撤回版本后恢复上一份清单；已经升级的用户不会因此降级，修复要靠更高的补丁版本。

## 边界

- 测试通道不是第二套发布流程：正式 Release 仍由维护者手工决定，`stable` 目录只由发布脚本写入。
- 通道内容对持有 URL 的人可读，不放内部资料、日志或私钥；测试包仍是已签名产物，不会影响正式用户。
- 不提供应用内通道切换，也不接受用户输入 endpoint；测试包靠构建期 `--config` 指向通道。
