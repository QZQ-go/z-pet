# 受控更新测试通道（qzq.zone 静态 feed）

> 维护人：qzq
> 建立：2026-10-30（ZP-2026-0112）
> 适用范围：应用内更新的真实链路验收，不含正式发布决策

> 2026-11-01 规划补充：[ZP-2026-0161](../tasks/ready/ZP-2026-0161-gitea-first-release-distribution.md) 规划公开 Gitea 发行页 / 版本资产与稳定静态 feed 分工，并后续接入 GitHub。本页“为什么不用 Gitea Release”解释的是 2026-10-30 选择静态更新清单的原因，不代表 Gitea 不能托管公开版本资产；当前线上状态须在实施时复核。

## 为什么不用 Gitea Release

Gitea 1.27.3 没有实现 GitHub 的 `releases/latest/download/<asset>` 路由，且 `QZQ/z-pet` 是私有仓，匿名客户端拿不到资产。因此 z-pet 的更新清单不再走 Gitea Release：

| 用途 | 地址 |
| --- | --- |
| 正式主源 | `https://github.com/QZQ/z-pet/releases/latest/download/latest.json`（GitHub Release） |
| 正式镜像 | `https://qzq.zone/z-pet-updates/stable/latest.json`（本机 nginx 静态目录） |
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
- `--remote-dir` 必须是无 shell 元字符的绝对 POSIX 路径，`--ssh` 必须是主机别名或 `user@host`；输出会隐藏测试通道随机段。HTTPS 回读仍可通过 `--verify-url` 确认清单版本。
- 每个平台必须恰好一个产物；同平台出现两个包时报错，不猜版本。
- 拒绝 MSI、空签名、以及签名里的 `version:` 与公告版本不一致。
- `--current-version` 给出时，公告版本必须严格更高，否则阻断——避免发布一个"更新了但什么也没发生"的通道。
- 产物按 `z-pet_<version>_aarch64.app.tar.gz` / `z-pet_<version>_x64-setup.exe` 规范化（tauri 原始产物名不含版本号）。
- 正式通道不接受单平台：不带 `--allow-partial-platforms` 时缺 Windows 产物直接失败。测试通道按需加这个开关。

## 验收

```bash
curl -fsS https://qzq.zone/z-pet-updates/test/<channel-secret>/latest.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).version))'
```

应用内路径：装上带测试通道 endpoints 的基线包 → 高级 → 关于 → 检查更新 → 下载 → 重启更新 → 复核版本与 app local data。

- 下载不自动退出、`app-update-installed.json` 与进程启动时间一致、`ai-settings.json` / `state/` / `chat/` / `skills/` 逐文件哈希不变，是数据连续性的判定方式。
- Windows 侧在同一通道做首次安装、应用内更新与重启；它不再需要本地 HTTPS feed，这是本通道的主要目的。

## 故障注入

真实网络演练不必再起本地服务：

```bash
# 在服务器上临时限速该 location（约 40 KiB/s，低于 128 KiB/s 切源阈值）
sudo sed -i 's#alias /var/www/z-pet-updates/;#alias /var/www/z-pet-updates/; limit_rate 40k;#' /etc/nginx/conf.d/z-pet-updates-location.inc
sudo nginx -t && sudo systemctl reload nginx
# 演练结束后删掉 limit_rate 并再次 reload
```

清单不可达：临时把 `latest.json` 改名即可。注意测试通道只有一条 endpoint，单次切源需要两条源，切源循环仍用本地双 feed 或把 GitHub 正式源接进来验证。

## 回滚与清理

- nginx 改动前的配置备份在 `/root/deploy/backups/nginx-z-pet-feed-<timestamp>/qzq.zone.conf`。
- 撤销整个通道：删除 include 行与 `/etc/nginx/conf.d/z-pet-updates-location.inc`，`nginx -t && systemctl reload nginx`，再删除 `/var/www/z-pet-updates/`。
- 通道里的包可以随时替换；只要 `latest.json` 的版本不降低，已安装的测试包不会因此降级（客户端只接受更高版本）。

## 边界

- 测试通道不是第二套发布流程：正式 Release 仍由维护者手工决定，`stable` 目录只由同一脚本写入。
- 通道内容对持有 URL 的人可读，不放内部资料、日志或私钥；测试包仍是已签名产物，不会影响正式用户。
- 不提供应用内通道切换，也不接受用户输入 endpoint；测试包靠构建期 `--config` 指向通道。
