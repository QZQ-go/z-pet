# 受管 Python Windows x64 实测（2026-11-01）

ZP-2026-0158 B 的 Windows 侧补测证据，也是 E 发行验收中"Windows 运行文件布局"的第一段事实。此前的 Windows 实测（[skill_run Windows 报告](./skill-run-windows-verification-2026-11-02.md)）只覆盖受管 Node；受管 Python 与 `build:python` 从未在 Windows 上跑过。

## 环境与准备

- 主机：`magic`（HONOR DRB-P，Windows 11 10.0.26300，Core Ultra 5 225H / 32GB），Node 24.19.0、npm 11.17.0、cargo 1.98.1、WebView2 156.0.4314.58。按主机映射，Windows 构建与发行验收由该机承接。
- 源码：把本机 `dev` 打成 git bundle 传到 magic 后 `git fetch` + `merge --ff-only`，工作树停在提交 `0ef2aeef`（与提交方同一 commit，工作树干净）；`src-tauri/binaries/` 的 Windows 官方 Node 24.21.0 与 `resources/pi` 沿用既有未跟踪内容。
- 受管 Python：`npm run build:python` 在 magic 上首次真实执行，产物 `src-tauri/resources/authoring/python/` 为 **2577 文件 / 65,576,588 字节**，`python-runtime.json` 的 `target` 为 `x86_64-pc-windows-msvc`、`version` 为 `3.12.16`，`Lib/site-packages` 含 `PIL` 与 `pillow-13.0.0.dist-info`。

## 结果

Windows x64 真实执行：

```
cargo test --lib skill_run     9 passed（新增 managed-python 用例在本机真实跑起，此前 Windows 只有 8 个）
cargo test --lib python_runtime  5 passed
cargo test --lib authoring       8 passed
npm run build                  通过（tsc + vite）
npm run docs:check             通过
```

`skill_run_executes_a_synthetic_skill_with_the_managed_python` 在 Windows 上真实执行：读取中文名 JSON、导入邻接 `helper.py`、经随包 Pillow 生成并回读 PNG、写出中文 JSON 产物，`ok` / `exitCode 0` / 资源计数与产物内容全部由断言核对。中文与空格路径、global/import 多套组、附件 `inputs` 交接、超时与取消用例同批通过。

`cargo test --lib` 全量：0154 的契约条目提交前为 588 passed / 1 failed / 7 ignored，失败项 `every_registered_application_command_has_one_policy` 的差集正是那批未提交条目，把该文件临时放上 magic 后同一用例当场通过。该提交并入、工作树停到 `f4ec802c` 后复跑为 **594 passed / 0 failed / 7 ignored**。

`npm test`（388 文件）在该机上受并行负载影响出现 5 秒级超时偶发，详见下节；本次涉及的文件单独复跑全部通过。

## 本次暴露并修复的缺陷

1. **受管 Python 探针在 Windows 上必然误报版本不符**（阻断 `build:python`）。探针输出按 `\n` 切分，Windows 解释器给的是 CRLF，`13.0.0\r` 与锁定值比较失败，报 `Preinstalled Pillow reports 13.0.0, expected 13.0.0`。改为按 `/\r?\n/` 解析（`parseProbeOutput`）并补 LF/CRLF 用例。该缺陷在 macOS 上不可见，此前"受管 Python 已真实执行"的结论只对 macOS 成立。
2. **NTFS 目录项顺序打破两条新断言**（仅测试）。`readdir` 在 NTFS 上给出的顺序与 APFS 不同，两处 `toEqual` 改为排序后比较。
3. **`downloadBounded` 拒绝一切重定向，干净缓存永远下不到产物**。GitHub release 资产与 PyPI wheel 都靠 302 到实际存储域，原实现 `redirect: "error"` 直接失败（macOS 上以空缓存复跑同样报 `unexpected redirect`，此前本机成功只是因为缓存已提前种好）。改为跟随重定向；锁定 SHA-256 仍是唯一信任边界，并在本地 302 服务上补测试。
4. **300 秒总超时卡住 45 MB 归档**。Windows 归档在慢链路上数分钟内下不完（实测一次 300 秒被中断）。改为"停滞 120 秒 + 总量 900 秒"的有界下载。

## 边界与未覆盖

- magic 到 GitHub 的出网当前不稳定（一次传输超时、一次连接超时、一次 `ECONNRESET`），因此 Windows 侧最终用与本机相同、逐字节哈希校验过的缓存归档完成构建；**干净缓存下载**只在 macOS 上端到端验证通过（1305 文件 / 69,719,398 字节），Windows 的干净下载未取得通过证据。发行构建若在该网络下重跑，需要可用的出网或预置缓存。
- `npm test` 在该机默认并行度下有 6 文件 / 12 用例失败，`--maxWorkers=2` 下收敛到 1 文件 / 2 用例；失败全部是 5 秒超时型（`ops/pet-control.test.mjs`、`ops/sync-pet-production-skill.test.mjs`、`check-character-context-boundary`、`e2e-ai-model-pool-view`、`pet-suite-package-archive` 的 `spawnSync ETIMEDOUT`）。逐文件单独复跑均通过（pet-control 15/15 两次、四文件批跑 51/51）。该机 Defender 实时防护开启且只排除了 `C:\Program Files\HONOR`，判定为主机负载导致的既有超时敏感用例，不是 0158 引入的回归；未改这些用例的超时值。
- 未覆盖：NSIS 安装包形态、安装后资源布局、包体增量与离线重跑、升级/回滚一致性（属 E，且 C 的作者组件与官方脚本尚未交付）；桌面 GUI 与真实 provider 的 M2 路径同样未覆盖。
- 签名边界不变：Windows 侧不持有 updater 私钥，签名仍在 Mac 分离完成。
