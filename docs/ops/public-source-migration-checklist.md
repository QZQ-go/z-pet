# GitHub 源码公开与托管迁移检查表

> 维护人：qzq
> 建立：2026-11-28
> 适用范围：首次将 z-pet 源码仓公开并把源码协作迁至 GitHub 前
> 目标结构为 GitHub 作为唯一源码与协作事实源。Gitea 代码仓停止维护并转为只读。发行资产在京东云 OSS，stable feed 留在 `qzq.zone` 静态目录并继续作为旧客户端入口（[ZP-2026-0190](../tasks/done/ZP-2026-0190-oss-release-assets-and-gitea-release-retirement.md)）；Gitea 发行仓随该任务下线。

本表保留迁移阶段与验收证据。维护者于 2026-12-06 确认公开范围并完成源码切换，阶段 6 的 fork PR 验收和最终签核仍待完成。

本表检查的是源码公开与代码托管迁移。安装包的构建、签名、双源 Release 与客户端更新仍须单独通过[发行清单](./release-checklist.md)，GitHub 镜像和 updater 改造已于 2026-12-07 随 [ZP-2026-0166](../tasks/deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md) 搁置，安装包单源 OSS 即为当前最终形态。

迁移进度和 2026-12-06 候选 refs 的复扫证据见 [ZP-2026-0200](../tasks/verifying/ZP-2026-0200-github-public-source-migration.md)。

## 迁移目标和当前基线

- GitHub 承载唯一持续开发的源码仓、分支、tag、Issue、Pull Request 和 CI。
- Gitea 的 `QZQ/z-pet` 代码仓在迁移后设为只读并指向 GitHub，不再接受日常开发提交。
- `qzq.zone` stable feed 保留用于已安装客户端更新；版本资产自 ZP-2026-0190 起在京东云 OSS，Gitea 的 `QZQ/z-pet-releases` 不再保留。
- 若重启双源发行，同一版本的 OSS 资产与 GitHub Release 使用同一批构建和签名产物。
- 2026-12-06，stable feed 已公告 `0.3.0`。当前已发布客户端仅配置自有 stable feed（`qzq.zone` 静态清单，资产在 OSS），新增 GitHub 源必须通过后续客户端版本带入，旧客户端迁移由该 feed 承接。客户端当前配置见 [`tauri.conf.json`](../../src-tauri/tauri.conf.json)，stable feed 为 [`latest.json`](https://qzq.zone/z-pet-updates/stable/latest.json)。

## 阶段 1 冻结迁移范围与代码基线

- [x] 明确 GitHub owner/repository、默认分支、仓库公开时间和迁移负责人。2026-12-06 创建并公开 [QZQ-go/z-pet](https://github.com/QZQ-go/z-pet)，默认分支为 `main`，迁移负责人 qzq。
- [x] 记录迁移边界。源码和协作迁至 GitHub；stable feed 保留，资产继续由 OSS 承载。Gitea 发行仓资产迁移回执见 ZP-2026-0190。
- [x] 约定 `main` 为稳定集成分支、`dev` 为日常开发分支，要求 PR 与 `Linux checks`；tag 继续使用发布提交上的 annotated `vX.Y.Z`。源提交仍是 tag 对象的指向。
- [x] 2026-12-06 冻结 Gitea 写入，完成候选 refs 核对与增量扫描后，将 GitHub 设为公开唯一源码入口并归档 Gitea 代码仓。
- [x] 记录迁移 refs 和 tag 对象。基线 commit、分支和 annotated tag 对象见 [ZP-2026-0200](../tasks/verifying/ZP-2026-0200-github-public-source-migration.md)，最终公开分支 HEAD 见本表阶段 9 记录。
- [x] 核对 v0.2.4 的源码 commit 与 tag、OSS 资产、stable feed 和发行回执之间的关联，v0.3.0 tag 和当前 stable 同样完成核对。
- [x] 核对最新正式安装包 0.3.0 与注释 tag `v0.3.0` 对应。两个平台的 OSS 安装包均标记 tag 指向的源码提交 `20fbc9ef`。

**阶段通过条件**

迁移目标、命名和代码基线均有可复核记录，迁移期间不存在两个可写的源码事实源。

## 阶段 2 扫描完整 Git 历史和所有公开对象

- [x] 对最终公开的 `main`、`dev`、`v0.2.4`、`v0.3.0` refs 和增量提交复扫凭据、个人信息、内部路径、私有日志与用户数据。显式覆盖合并提交各父提交的差异和 PR 合并后的公开基线。
- [x] 检查已删除文件仍留在 Git 历史中的内容。首轮已用历史补丁扫描与 pickaxe 定位已删除文件中的内网地址。
- [x] 检查 Git LFS、子模块引用、Git notes、release/tag 说明和仓库附件等 Git 外或 refs 外的公开对象。无 LFS、notes 或当前子模块；两个原 tag 说明只含版本信息。该源码仓迁移无 Issue、PR 或仓库附件。发行仓 `QZQ/z-pet-releases` 的 15 个附件由 ZP-2026-0190 逐个下载、验签并归档。
- [x] 对首轮扫描结果逐项分类，保留脱敏报告、扫描工具版本、扫描范围和基线 commit。
- [x] 由维护者决定是否重写历史。2026-11-29 确认保留现有 Git 历史，接受历史提交中的作者邮箱和本机路径随源码公开，按原有 commit SHA 和 tag 迁移。

若后续发现真实凭据或其他须处理的敏感数据，先停止迁移。对真实凭据先撤销或轮换，再评估是否需要清理相关历史。若需重写历史，记录对 commit、tag、发行记录和既有下载链接的影响，生成新旧 refs 对照并重新扫描。

**阶段通过条件**

所有将公开的 refs 已完整扫描并由维护者审阅，敏感项已处理，复扫通过。报告不得包含原始凭据或用户内容。

### 进展记录

- 2026-11-29 首轮扫描使用 gitleaks 8.30.1，基线为 `0bf54be61a64e65079d75340b595b4b2e18d145b`，覆盖当时的 `main`、`dev`、`zp-0181` 和 tag `v0.2.4`。2599 个非合并提交的补丁产生 8 条命中，经核实均为测试数据。另行核对了凭据类文件名、内部地址、路径和用户数据文件名。个人和内部运维信息在此按类别记录，命中明细随本地脱敏报告保存在 `local/history-scan/2026-11-29/report.md`。
- 2026-11-29 复核发现首轮合并提交补扫命令未输出补丁。以本地 `dev` 的 `8e4763a7` 为记录基线，用 gitleaks 8.30.1 和 `--all --merges --diff-merges=separate` 补扫本地可见 refs 的 153 个合并提交。34 条命中均与首轮已确认的测试数据一致。
- 2026-12-06 对最终公开的 GitHub `main`、`dev` 和两个原 tag 复扫。8 条非合并补丁命中及 34 条合并补丁命中均来自四个已审阅测试夹具；提交正文与四次公开 CI 日志均为 0 条命中。原始历史保留由维护者在本次会话明确确认。

## 阶段 3 审查公开文件和本机运维资料

- [x] 审查 `AGENTS.md`、任务文档、记录、诊断报告和开发文档。当前文档中识别出的私有运维路径和主机信息已脱敏；保留历史原文由维护者明确授权公开。
- [x] 检查 `docs/ops/`、`ops/`、`.gitea/`、runner 配置、脚本示例和测试 fixture 中的私人路径、服务器拓扑、SSH alias、IP、账号名和机器配置。增量凭据扫描未发现真实值。
- [x] 公开文档保留可复现操作和脱敏验收结论。本地拓扑和凭据未添加到本次 GitHub Actions；公开 stable feed 和 OSS 资产入口仍可访问。
- [x] 核对 `.gitignore`、打包和发布入口，确认 `local/`、构建资源、诊断数据和用户 profile 不在迁移提交及发版资产中。
- [x] 核对干净克隆可按锁文件取得 npm、Pi/Node 和仓内 vendored 创作输入。受管 Python 与原生构建资源仍由阶段 7 跟进。
- [x] 盘点当前提交的第三方及 vendored 源码，并复核已有的上游许可和通知记录。
- [x] 核对 `NOTICE.md` 与当前 vendored 创作组件和构建范围。安装成品通知的剩余项记录在阶段 4。

**阶段通过条件**

公开文件清单经审阅，没有不应公开的私人运维资料，干净环境能够访问所有必要的公开构建输入。

## 阶段 4 完成逐项许可证与分发通知清点

维护者已同意以 MIT 发布自有代码和文档，以 CC BY-NC-SA 4.0 授权小Z、Q小舞和 28 张风铃镇插画。本表同时记录第三方内容的来源和剩余核对项。分发声明汇总于 [NOTICE](../../NOTICE.md)。

| 文件或组件 | 来源和许可 | 源码公开与随包范围 |
| --- | --- | --- |
| z-pet 自有代码、构建脚本和文档 | qzq，MIT。[根许可](../../LICENSE) | 源码仓保留全文，安装包路径为 `licenses/z-pet-MIT.txt`。 |
| 小Z、Q小舞及角色衍生美术 | qzq / z-pet，CC BY-NC-SA 4.0。[素材许可](../../src/assets/LICENSE.md) | 公开项目授权的美术。安装包保留署名和许可，Windows 安装向导侧栏的小Z美术适用同一条款。 |
| 风铃镇 28 张 WebP | qzq / z-pet 已选定 CC BY-NC-SA 4.0。制作记录列出模型、项目内参考和交付文件。[制作记录](../../src/assets/story/windbell/README.md) | 当前仓和前端构建均有 28 张图。维护者确认公开现有内容；素材审计未记录生成服务转发条款与参考图权利的具体证据。 |
| 当前应用图标、README 宣传图、历史截图 | z-pet 自制部分及其中的第三方角色和标识按各自权利来源。[素材审计](../material/reports/source-artwork-license-audit-2026-11-30.md) | README 图与历史截图随源码。当前应用图标也进安装包。维护者已确认公开范围；具体第三方素材来源和权利依据仍未补入审计材料。 |
| Tauri、Vite、TypeScript 初始图标，字体及 Lucide 图标 | 19 个 starter 文件与上游模板逐字节一致，Tauri 标志遵守上游许可和商标指南。未发现提交字体二进制，Lucide 保留 ISC 及 Feather 的 MIT 署名。[素材审计](../material/reports/source-artwork-license-audit-2026-11-30.md) | starter 文件只在 Git 历史。维护者已确认保留历史；TypeScript SVG 的精确版权依据尚未记录。Lucide 进入前端产物，许可由前端构建收集。 |
| z-pet-tool 创作组件 | 同一维护者，锁定的四个文件为 MIT。[来源与哈希](../../ops/authoring/zpet-tool-v2.lock.json) | 四个文件进入源码与安装包。独立创作产物也带上组件 MIT 原文。历史子模块是外部仓库的 Git 引用。 |
| Windows 安装脚本 | 从 Tauri CLI 2.10.1 模板改编，保留上游 MIT。[模板许可](../../src-tauri/windows/tauri-installer-MIT.txt) | 源码与安装资源均保留原文。实际使用的 NSIS 组件随 Windows 成品核对。 |
| Pi 与私有 Node | 按构建产物清点实际进入 Pi worker 的依赖。私有 Node 保留官方归档中的完整许可。[Pi/Node 清单](../../ops/pi/third-party/README.md) | 支持的安装包通过 `pi/THIRD-PARTY-NOTICES.txt` 和 `pi/licenses/` 提供原文。 |
| 受管 Python | 固定 CPython 3.12.16、Pillow 13.0.0。wheel 声明 MIT-CMU。[Python 许可来源](../../ops/authoring/python-licenses/README.md) | 两平台资源从固定归档准备。保留 CPython、Pillow 和完整上游归档内的按平台补充文本。Windows 另核对 VC++ DLL 再分发条件。 |
| 前端和创作验证器的 npm 依赖 | 264 个锁定包位置均声明许可。前端实际输出 12 个 npm 包及 Vite 预加载代码，独立验证器包含 fflate。[依赖审计](../material/reports/application-dependency-license-audit-2026-11-30.md) | 源码仓锁定依赖。构建按实际贡献代码生成许可文本，安装包的路径见 NOTICE。 |
| Rust、静态链接组件与 Windows 安装器 | 563 个 Cargo 锁定包有许可声明，两平台普通解析图合计 340 个包。[依赖审计](../material/reports/application-dependency-license-audit-2026-11-30.md) | 随包提供五个 MPL 2.0 组件的对应源码、根证书 CDLA 原文和 WebView2 Loader 上游通知。继续补齐其余原生组件与 NSIS 通知。[原生依赖通知](../../src-tauri/resources/dependency-notices/NATIVE-NOTICES.txt) |
| 用户导入的 `.zpet` | 素材提供方自己的元数据和适用条款。[项目声明](../../NOTICE.md) | 导入内容由用户提供，项目许可范围见根许可和素材许可。 |

- [x] 建立组件级许可清单，并区分源码、历史对象和随包内容。
- [x] 对齐根 `LICENSE`、素材许可、`NOTICE.md` 和 README。保留 Windows 安装模板的原版权声明。
- [x] 按实际进入构建的 JavaScript 生成依赖通知和完整许可文本。
- [x] 维护者于 2026-12-06 授权按已审阅范围公开风铃镇插画、当前应用图标、README 图和历史素材，并保留原始历史与 tag。此项记录公开范围决定，不补写未经核实的第三方来源或条款。
- [x] 生成应用 Rust 依赖通知，收录工具链与原生组件的许可及来源，复验两平台安装包。Windows 安装器随包说明记录了 `nsis-tauri-utils` 0.5.3 上游发布的溯源范围。[Rust 验收回执](../tasks/verifying/ZP-2026-0200-github-public-source-migration.md#rust-随包通知验收)
- [x] 确认 Windows 受管 Python 所附 VC++ 运行库的再分发依据和文件来源，验证首次安装、旧版 passive 更新和静默安装的条款同意行为。[Windows VC++ 验收](../tasks/verifying/ZP-2026-0200-github-public-source-migration.md#2026-12-09-windows-vc-运行库条款)
- [x] 维护者审阅最终拟公开 refs 和素材范围并确认公开。决策时间与范围见本次迁移任务记录。

2026-11-30 核对了 28 张风铃镇源图、生产清单与 Vite 输出的 SHA-256。新构建的 macOS arm64 `.app` 已逐项核对项目和素材原文、前端及创作通知、原生部分通知、Python 的 14 份补充许可和 Pi/Node 运行时。Windows x64 已核对准备目录中的项目配置及锁定运行时资源，包括 10 份 Python 补充许可、37 项 Pi 包和私有 Node 许可。Windows NSIS 安装包仍待构建和解包验收。

**阶段通过条件**

许可证矩阵与源码、README、NOTICE 和两个平台安装包中的许可证文件逐项对应，所有例外素材均有明确结论。

## 阶段 5 更新公开协作与安全入口

- [x] 更新 `CONTRIBUTING.md` 的 Node.js 版本、分支约定、测试命令和 PR 要求。
- [x] 更新 `SECURITY.md`，提供可用的私下漏洞报告方式并提醒不要在公开 Issue 发布可利用细节或凭据。
- [x] 将适用 Issue 和 Pull Request 模板迁移到 GitHub 识别的位置，模板不要求提交私密信息。
- [x] 更新 README 的源码仓、0.3.0 下载链接、系统支持、签名提示、许可证和外部工具链接。
- [x] 审核 CODEOWNERS（当前无需新增）、贡献者说明、项目联系方式、GitHub 仓库描述和主页链接。
- [x] 检查当前贡献入口和产品帮助中的源码仓链接。旧 Gitea PR 地址仅保留为历史验收引用。发行资产指向 OSS，旧客户端 feed URL（`qzq.zone` 静态目录）不变。

**阶段通过条件**

新贡献者可以仅凭公开 GitHub 页面找到源码、安装包、贡献流程和私下安全报告入口，文档中不会混淆 GitHub 源码仓与发行资产源。

## 阶段 6 迁移 CI 并验证仓库安全配置

2026-11-29 维护者确认首批 CI 方案。GitHub Actions 承担日常 PR 检查。macOS Apple Silicon 和 Windows x64 的 Rust/Tauri 验证首轮由受控环境人工执行，回执归入阶段 7。正式安装包的构建、签名、上传和 stable 更新清单推进继续由维护者按[发行清单](./release-checklist.md)手工触发。

- [x] 在 GitHub 托管 Linux runner 上为 Pull Request 及 `main`、`dev` push 运行 `npm test`、`npm run build` 和 `npm run docs:check`。
- [ ] fork PR 通过 `pull_request` 在 GitHub 托管 runner 隔离运行。核查最小 token 权限、缓存边界和 Actions 配置，确认 PR 作业无法访问发布凭据、签名密钥或维护者机器。2026-12-09 已复核工作流权限、缓存、Actions 配置和凭据入口，均满足隔离要求；审批与实际运行记录待其他 GitHub 账号提交 fork PR，解除条件见 [fork PR 隔离复核](../tasks/verifying/ZP-2026-0200-github-public-source-migration.md#2026-12-09-fork-pr-隔离复核)。
- [x] 在 GitHub 配置 `main` 和 `dev` 分支保护。切换时两条分支都启用了必需 PR 和 `Linux checks`。维护者随后确认 `dev` 允许直接推送，`Linux checks` 在推送后运行。`main` 要求 PR、`Linux checks` 和解决讨论，审批数为 0。两条分支均禁止 force push 和删除，保护对管理员生效。[贡献指南](../../CONTRIBUTING.md#提交与-pull-request)
- [x] 2026-12-07 退役 Gitea 自托管 runner 并删除仓内旧工作流。维护者确认后，`QZQ/z-pet` 的两个仓库级 runner（Linux 容器与 macOS）已停用并注销，主机上的服务、登记文件与任务镜像已删除；`.gitea/` 下的工作流与模板、`ops/gitea-runner/README.md` 一并移除。GitHub Actions 不运行 Rust 测试，Rust 测试与 macOS / Windows 原生构建仍由维护者在受控环境手工执行。

**阶段通过条件**

GitHub 上的 PR 和推送检查均有实际运行记录，fork PR 的隔离与权限已验证，分支保护的必需检查名称与实际运行的检查一致。

## 阶段 7 从干净公开克隆验证构建与测试

- [x] 用匿名会话从公开 GitHub 仓克隆候选 `main`，commit 为 `8f9e2aef`。
- [x] 按锁文件进行干净安装并运行通用测试、构建和文档检查。GitHub 托管 runner 对迁移 PR 和两次分支推送均通过。
- [x] 核验 Pi/Node 固定资源及创作组件来源和锁定信息。受管 Python 和原生 Tauri 资源随阶段 7 的双平台原生构建继续验收。
- [x] 从 GitHub 公开仓的同一提交干净克隆，在受控的 macOS Apple Silicon 与 Windows x64 环境手工验证 Rust/Tauri 编译和随包资源构建。2026-12-08 生成 macOS `.app`、`.dmg` 和 Windows NSIS `.exe`，环境、命令及产物摘要见[任务回执](../tasks/verifying/ZP-2026-0200-github-public-source-migration.md#2026-12-08-收尾复核)。
- [x] 干净构建没有读取 `local/`、个人凭据或私有 profile；迁移后的 Actions 仅授予 `contents: read` 且 checkout 不保留凭据。
- [x] Linux Actions 与本机干净克隆门禁通过。

**阶段通过条件**

公开克隆能按公开说明完成承诺的测试与构建，未隐式依赖私人状态，未覆盖项有明确说明和发布范围约束。

## 阶段 8 GitHub 迁移演练与公开前复核

- [x] 先在私有 GitHub 仓演练迁移，再推送约定分支、tag、LFS 对象（无对象）和必要仓库文件。
- [x] 对照阶段 1 refs 清单，验证 `main`、`dev` HEAD、两个 tag 指向和 tag 对象。没有 Git LFS。
- [x] 验证 Issue/PR 模板、Actions、分支保护、匿名 clone 和源码链接。GitHub Release 资产原由独立的 ZP-2026-0166 处理（2026-12-07 已搁置于 deferred/），安装包仍由 OSS 承载。
- [x] 通过匿名 Git clone 与 GitHub REST API 检查仓库公开内容。
- [x] 公开前复扫凭据和隐私，并核对最终默认分支、tag、仓库描述及附件范围。
- [x] 最终 refs、扫描摘要、CI 结果和维护者执行确认见 [ZP-2026-0200](../tasks/verifying/ZP-2026-0200-github-public-source-migration.md)。

**阶段通过条件**

演练结果与计划一致，公开前复扫通过，所有公开页面和仓库设置均经人工检查。

## 阶段 9 切换唯一源码事实源

- [x] 冻结 Gitea 源码仓写入，完成最后 refs 对比并推送至 GitHub。
- [x] 核对全部受支持分支与 tag。GitHub `main=8f9e2aef`、`dev=269fcbd8`；tag `v0.2.4=cb92af66` 和 `v0.3.0=cff9353b`，保留原 annotated tag 对象。
- [x] 将 GitHub 设为唯一日常源码协作入口，更新本机 origin、GitHub Actions、公开项目文档和 Gitea 主页。
- [x] 将原私有 Gitea `QZQ/z-pet` 更新为迁移说明并归档为只读；stable feed 和 OSS 发行资产保持独立。
- [x] 通过匿名 clone 和 API 验证 GitHub 源码及 tag 可访问。Gitea API 返回 `archived=true`，无待迁移 issue 或 PR。
- [x] 对照 stable feed 和 0.3.0 发行回执，确认此次源码迁移未改已发布安装包、updater 公钥、客户端 identifier、profile 路径或旧版更新入口。

**阶段通过条件**

日常开发只发生在 GitHub，Gitea 代码仓只读，发行用的 stable feed 与 OSS 资产继续可用。

## 阶段 10 双源发行和旧客户端过渡的历史方案

以下门禁随 [ZP-2026-0166](../tasks/deferred/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md) 搁置。重新立项时按该任务验证。

- [ ] 在新的发布计划中将 GitHub 作为源码 commit/tag 的事实来源，并显式列出 GitHub Release 与 OSS 的发行目标。
- [ ] 对候选版本只构建和签名一批双平台产物，再将相同文件发布到两边。
- [ ] 验证两边所有安装包和 updater 资产可匿名下载，字节哈希与 updater 签名一致。
- [ ] 验证两边更新清单的版本、平台、文件名和签名一致，再按受控顺序推进公告。
- [ ] 注入或演练部分发布失败，确认回执能区分已上传、已公开、feed 已推进和回读失败状态，续跑前会先读取真实线上状态。
- [ ] 在包含 GitHub endpoint 的候选客户端中验证自有源优先、最多一次镜像切换、镜像身份不一致拒绝、手动重试及失败后原应用继续可用。
- [ ] 从已发布的自有源单源 `0.2.4` 客户端升级到过渡版本，再验证新客户端在自有源失败时能使用 GitHub 镜像。
- [ ] 在 macOS Apple Silicon 和 Windows x64 实际安装包上复验安装、更新、重启、数据连续性和发行说明。
- [ ] 保留 stable feed 与历史版本资产，直到受支持旧客户端的更新路径已验收且迁移说明完整。

**阶段通过条件**

双平台客户端和两个发行源均完成真实验收，旧单源客户端可经自有 feed 获得双源能力，失败与部分成功均有可复核回执。

## 最终公开与发布签核

源码托管迁移收尾按阶段 1 至 9 签核。任何后续版本按[发行清单](./release-checklist.md)验收。

- [ ] 阶段 1 至 9 均有通过证据，GitHub 是唯一源码事实源。
- [ ] 完整历史扫描通过，许可矩阵及源码和安装包 notices 审阅通过。
- [ ] README、CONTRIBUTING、SECURITY、Issue/PR 模板、CI 和 GitHub 仓库保护均已验证。
- [x] 干净公开克隆的通用门禁与双平台原生构建通过。
- [x] GitHub 源码仓匿名可读且仓库链接无误，旧 Gitea 源码仓为只读。
- [ ] 维护者确认公开仓库、版本、源码 commit、Release 资产和公告目标。

**签核记录**

| 项目 | 记录 |
| --- | --- |
| GitHub 仓库 |  |
| 发布版本 / 源码 commit |  |
| 历史扫描报告 |  |
| 许可证审阅记录 |  |
| CI / 干净克隆回执 |  |
| Gitea 代码仓只读确认 |  |
| 双源发行回执（如适用） |  |
| 维护者与日期 |  |
