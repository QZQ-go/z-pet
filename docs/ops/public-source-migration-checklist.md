# GitHub 源码公开与托管迁移检查表

> 维护人：qzq
> 建立：2026-11-28
> 适用范围：首次将 z-pet 源码仓公开并把源码协作迁至 GitHub 前
> 目标结构为 GitHub 作为唯一源码与协作事实源。Gitea 代码仓停止维护并转为只读。发行资产在京东云 OSS，stable feed 留在 `qzq.zone` 静态目录并继续作为旧客户端入口（[ZP-2026-0190](../tasks/verifying/ZP-2026-0190-oss-release-assets-and-gitea-release-retirement.md)）；Gitea 发行仓随该任务下线。

本表按阶段顺序执行。当前阶段所有项目通过并留下证据后，才进入下一阶段。任一阻断项未解决时，不公开 GitHub 源码仓，不宣布迁移完成，也不发布依赖迁移的新版客户端。

本表检查的是源码公开与代码托管迁移。安装包的构建、签名、双源 Release 与客户端更新仍须单独通过[发行清单](./release-checklist.md)，GitHub 镜像和 updater 改造按 [ZP-2026-0166](../tasks/ready/ZP-2026-0166-github-release-mirror-and-dual-source-updates.md) 验收。

迁移进度和 2026-12-06 候选 refs 的复扫证据见 [ZP-2026-0200](../tasks/doing/ZP-2026-0200-github-public-source-migration.md)。

## 迁移目标和当前基线

- GitHub 承载唯一持续开发的源码仓、分支、tag、Issue、Pull Request 和 CI。
- Gitea 的 `QZQ/z-pet` 代码仓在迁移后设为只读并指向 GitHub，不再接受日常开发提交。
- `qzq.zone` stable feed 保留用于已安装客户端更新；版本资产自 ZP-2026-0190 起在京东云 OSS，Gitea 的 `QZQ/z-pet-releases` 不再保留。
- 同一版本的 OSS 资产与 GitHub Release 使用同一批构建和签名产物。不得在两个平台分别构建出内容不一致的包。
- 截至 2026-11-28，stable feed 已公告 `0.2.4`。当前已发布客户端仅配置自有 stable feed（`qzq.zone` 静态清单，资产在 OSS），新增 GitHub 源必须通过后续客户端版本带入，旧客户端迁移由该 feed 承接。客户端当前配置见 [`tauri.conf.json`](../../src-tauri/tauri.conf.json)，stable feed 为 [`latest.json`](https://qzq.zone/z-pet-updates/stable/latest.json)。

## 阶段 1 冻结迁移范围与代码基线

- [ ] 明确 GitHub owner/repository、默认分支、仓库公开时间和迁移负责人。
- [ ] 记录迁移边界。源码和协作迁至 GitHub；stable feed 按上述目标保留，Gitea 发行仓的资产迁移、归档与下线由 ZP-2026-0190 记录。
- [ ] 约定 `main`、`dev` 的用途、分支保护要求、release tag 规则及发布 commit 的选择方式。
- [ ] 约定迁移期间的写入冻结窗口，避免最终镜像期间 GitHub 与 Gitea 产生不同的新提交。
- [ ] 记录迁移开始时的全部分支、tag、HEAD commit、tag 对象及必要的 Git LFS 对象清单。
- [ ] 核对 v0.2.4 的源码 commit 与 tag、发行资产（原 Gitea Release，现 OSS）、stable feed 和发行回执之间的关联。
- [x] 核对最新正式安装包 0.3.0 与注释 tag `v0.3.0` 对应。两个平台的 OSS 安装包均标记 tag 指向的源码提交 `20fbc9ef`。

**阶段通过条件**

迁移目标、命名和代码基线均有可复核记录，迁移期间不存在两个可写的源码事实源。

## 阶段 2 扫描完整 Git 历史和所有公开对象

- [ ] 对最终将公开的全部分支、tag、其他 refs 和 Git 对象复扫凭据、个人信息、内部路径、私有日志与用户数据。显式检查合并提交相对各父提交的差异，并覆盖首轮基线之后的增量。
- [x] 检查已删除文件仍留在 Git 历史中的内容。首轮已用历史补丁扫描与 pickaxe 定位已删除文件中的内网地址。
- [ ] 检查 Git LFS、子模块引用、Git notes、release/tag 说明和仓库附件等 Git 外或 refs 外的公开对象。（LFS、子模块、notes、tag 说明已核清为无敏感内容；发行仓 `QZQ/z-pet-releases` 的 15 个附件已由 ZP-2026-0190 逐个下载、验签并归档，它们是公开安装包，与源码仓无关）
- [x] 对首轮扫描结果逐项分类，保留脱敏报告、扫描工具版本、扫描范围和基线 commit。
- [x] 由维护者决定是否重写历史。2026-11-29 确认保留现有 Git 历史，接受历史提交中的作者邮箱和本机路径随源码公开，按原有 commit SHA 和 tag 迁移。

若后续发现真实凭据或其他须处理的敏感数据，先停止迁移。对真实凭据先撤销或轮换，再评估是否需要清理相关历史。若需重写历史，记录对 commit、tag、发行记录和既有下载链接的影响，生成新旧 refs 对照并重新扫描。

**阶段通过条件**

所有将公开的 refs 已完整扫描并由维护者审阅，敏感项已处理，复扫通过。报告不得包含原始凭据或用户内容。

### 进展记录

- 2026-11-29 首轮扫描使用 gitleaks 8.30.1，基线为 `0bf54be61a64e65079d75340b595b4b2e18d145b`，覆盖当时的 `main`、`dev`、`zp-0181` 和 tag `v0.2.4`。2599 个非合并提交的补丁产生 8 条命中，经核实均为测试数据。另行核对了凭据类文件名、内部地址、路径和用户数据文件名。个人和内部运维信息在此按类别记录，命中明细随本地脱敏报告保存在 `local/history-scan/2026-11-29/report.md`。
- 2026-11-29 复核发现首轮合并提交补扫命令未输出补丁。以本地 `dev` 的 `8e4763a7` 为记录基线，用 gitleaks 8.30.1 和 `--all --merges --diff-merges=separate` 补扫本地可见 refs 的 153 个合并提交。34 条命中均与首轮已确认的测试数据一致。
- 最终公开前，仍须对候选 refs 完成复扫和维护者审阅，并检查 Gitea 仓库附件（发行仓附件的迁移与归档回执见 ZP-2026-0190）。当前公开文件中的私人运维信息按阶段 3 审查。

## 阶段 3 审查公开文件和本机运维资料

- [ ] 审查 `AGENTS.md`、任务文档、记录、诊断报告和开发文档，判断哪些适合作为公开项目材料，哪些含个人或内部流程信息。
- [ ] 检查 `docs/ops/`、`ops/`、`.gitea/`、runner 配置、脚本示例和测试 fixture 中的私人路径、服务器拓扑、SSH alias、IP、账号名和机器配置。
- [ ] 在公开文档保留可复现的操作约定、参数接口和脱敏验收结论。将真实拓扑、维护者的机器分工、通道位置与恢复步骤迁入维护者私有运维资料，实际计划与运行配置落在已忽略的本机目录。客户端当前依赖的公开 stable feed 和公开版本资产入口按发行约定保留。
- [ ] 核对 `.gitignore`、打包脚本和发布脚本不会把 `local/`、构建产物、凭据、诊断数据或用户 profile 纳入提交和发行附件。
- [ ] 核对干净克隆能按锁文件校验并构建仓内 vendored 创作组件。盘点其上游归属、再分发条件与更新流程，同时检查其他构建输入能按锁定版本取得。
- [ ] 检查提交中的第三方和 vendored 源码范围，记录公开仓必须保留的上游 notices。
- [ ] 核对 `NOTICE.md` 描述的外部创作工具和 vendored 组件范围，与当前构建、实际打包内容和上游署名要求一致。

**阶段通过条件**

公开文件清单经审阅，没有不应公开的私人运维资料，干净环境能够访问所有必要的公开构建输入。

## 阶段 4 完成逐项许可证与分发通知清点

维护者已同意以 MIT 发布自有代码和文档，以 CC BY-NC-SA 4.0 授权小Z、Q小舞和 28 张风铃镇插画。本表同时记录第三方内容的来源和剩余核对项。分发声明汇总于 [NOTICE](../../NOTICE.md)。

| 文件或组件 | 来源和许可 | 源码公开与随包范围 |
| --- | --- | --- |
| z-pet 自有代码、构建脚本和文档 | qzq，MIT。[根许可](../../LICENSE) | 源码仓保留全文，安装包路径为 `licenses/z-pet-MIT.txt`。 |
| 小Z、Q小舞及角色衍生美术 | qzq / z-pet，CC BY-NC-SA 4.0。[素材许可](../../src/assets/LICENSE.md) | 公开项目授权的美术。安装包保留署名和许可，Windows 安装向导侧栏的小Z美术适用同一条款。 |
| 风铃镇 28 张 WebP | qzq / z-pet 已选定 CC BY-NC-SA 4.0。制作记录列出模型、项目内参考和交付文件。[制作记录](../../src/assets/story/windbell/README.md) | 当前仓和前端构建均有 28 张图。最终公开前确认当时使用的生成服务或中转条款及参考图权利，授权正文与角色图共用。 |
| 当前应用图标、README 宣传图、历史截图 | z-pet 自制部分及其中的第三方角色和标识按各自权利来源。[素材审计](../material/reports/source-artwork-license-audit-2026-11-30.md) | README 图与历史截图随源码。当前应用图标也进安装包。须确认含佩丽卡、鲸鱼娘等角色的宣传图及当前应用图标的具体使用范围。 |
| Tauri、Vite、TypeScript 初始图标，字体及 Lucide 图标 | 19 个 starter 文件与上游模板逐字节一致，Tauri 标志遵守上游许可和商标指南。未发现提交字体二进制，Lucide 保留 ISC 及 Feather 的 MIT 署名。[素材审计](../material/reports/source-artwork-license-audit-2026-11-30.md) | starter 文件只在 Git 历史，按上游保留署名。须核实历史 TypeScript SVG 的版权授权。Lucide 进入前端产物，许可由前端构建收集。 |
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
- [ ] 公开前核实风铃镇生成服务条款、当前应用图标、README 图和其他历史素材。对缺少依据的文件取得授权或由维护者决定替换和历史处理方式。
- [ ] 确认 Rust 原生链接依赖、Windows 安装器及受管运行时使用的完整通知，并逐项检查两平台最终安装包。
- [ ] 维护者审阅最终拟公开 refs 的素材范围与授权证据。

2026-11-30 核对了 28 张风铃镇源图、生产清单与 Vite 输出的 SHA-256。新构建的 macOS arm64 `.app` 已逐项核对项目和素材原文、前端及创作通知、原生部分通知、Python 的 14 份补充许可和 Pi/Node 运行时。Windows x64 已核对准备目录中的项目配置及锁定运行时资源，包括 10 份 Python 补充许可、37 项 Pi 包和私有 Node 许可。Windows NSIS 安装包仍待构建和解包验收。

**阶段通过条件**

许可证矩阵与源码、README、NOTICE 和两个平台安装包中的许可证文件逐项对应，所有例外素材均有明确结论。

## 阶段 5 更新公开协作与安全入口

- [ ] 更新 `CONTRIBUTING.md` 的 Node.js 版本、分支约定、测试命令和 PR 要求，使其与当前仓库规则一致。
- [ ] 更新 `SECURITY.md`，提供 GitHub 仓可用的私下漏洞报告方式，并明确不要在公开 Issue 发布可利用细节或凭据。
- [ ] 将 `.gitea/` 下适用的 Issue 与 Pull Request 模板迁移到 GitHub 识别的位置，并检查模板不要求提交私密信息。
- [ ] 更新 README 的源码仓、Release 下载页、系统支持、签名提示、许可证和外部工具链接。
- [ ] 审核 `CODEOWNERS`、贡献者说明、项目联系方式、仓库描述和主页链接。
- [ ] 检查所有文档、脚本和产品内帮助中的旧 Gitea 源码 URL，更新为 GitHub 源码地址。发行资产指向 OSS，旧客户端 feed URL（`qzq.zone` 静态目录）不变。

**阶段通过条件**

新贡献者可以仅凭公开 GitHub 页面找到源码、安装包、贡献流程和私下安全报告入口，文档中不会混淆 GitHub 源码仓与发行资产源。

## 阶段 6 迁移 CI 并验证仓库安全配置

2026-11-29 维护者确认首批 CI 方案。GitHub Actions 承担日常 PR 检查。macOS Apple Silicon 和 Windows x64 的 Rust/Tauri 验证首轮由受控环境人工执行，回执归入阶段 7。正式安装包的构建、签名、上传和 stable 更新清单推进继续由维护者按[发行清单](./release-checklist.md)手工触发。

- [ ] 在 GitHub 托管的 Linux runner 上为 Pull Request 和约定分支的 push 运行 `npm test`、`npm run build` 和 `npm run docs:check`。
- [ ] fork PR 通过 `pull_request` 在 GitHub 托管 runner 隔离运行。核查最小 token 权限、缓存边界和 Actions 配置，确认 PR 作业无法访问发布凭据、签名密钥或维护者机器。
- [ ] 在 GitHub 配置 `main` 分支保护、必需检查、Review 要求和 tag/Release 权限，验证普通贡献者无法绕过门禁。

**阶段通过条件**

GitHub 上的 PR 和推送检查均有实际运行记录，fork PR 的隔离与权限已验证，分支保护的必需检查名称与实际运行的检查一致。

## 阶段 7 从干净公开克隆验证构建与测试

- [ ] 在没有维护者个人缓存、私有凭据和私有 checkout 的干净环境克隆候选 GitHub 仓。
- [ ] 按公开文档安装锁定依赖并运行通用测试、构建和文档检查。
- [ ] 验证仓内固定的创作组件可按锁文件校验，Pi/Node、受管 Python 和其他外部构建资源均能从公开来源按哈希准备。
- [ ] 从候选 GitHub 仓干净克隆，在受控的 macOS Apple Silicon 与 Windows x64 环境手工验证 Rust/Tauri 编译和随包资源构建，分别记录候选 commit、环境、命令与结果。
- [ ] 确认公开构建过程不会读取 `local/` 中的文件、个人凭据、私有 profile 或维护者机器特有路径。
- [ ] 比较候选 GitHub 仓的测试和构建结果与当前受控主线，记录尚未覆盖的平台和限制。

**阶段通过条件**

公开克隆能按公开说明完成承诺的测试与构建，未隐式依赖私人状态，未覆盖项有明确说明和发布范围约束。

## 阶段 8 GitHub 迁移演练与公开前复核

- [ ] 先在尚未公开的 GitHub 仓演练迁移，推送约定的分支、tag、LFS 对象和必要仓库文件。
- [ ] 对照阶段 1 的 refs 清单，验证分支 HEAD、tag 指向、tag 对象和 Git LFS 对象均按预期到达。
- [ ] 验证 Issue/PR 模板、Actions、分支保护、clone、源码链接和 Release 页面行为。
- [ ] 用匿名会话检查仓库可见性和公开内容，不依赖维护者登录态判断。
- [ ] 公开前再次运行凭据/隐私扫描，并审阅 GitHub 实际将公开的默认分支、tag、Release、附件和仓库描述。
- [ ] 记录最终公开 commit、refs 对照、扫描报告摘要、CI 结果、许可证审阅结论及维护者执行确认。

**阶段通过条件**

演练结果与计划一致，公开前复扫通过，所有公开页面和仓库设置均经人工检查。

## 阶段 9 切换唯一源码事实源

- [ ] 在已声明的冻结窗口停止 Gitea 源码仓写入，推送最终增量至 GitHub。
- [ ] 再次比较全部受支持分支和 tag，确认没有冻结后遗漏提交。
- [ ] 将 GitHub 设为唯一日常协作入口，更新团队、本机开发环境、CI、项目文档和链接。
- [ ] 将 Gitea `QZQ/z-pet` 代码仓设为只读，仓库首页说明迁移位置。保留 stable feed 的发行操作能力；`QZQ/z-pet-releases` 的去留由 ZP-2026-0190 决定。
- [ ] 用全新匿名会话验证 GitHub 源码、tag 和文档链接可访问，验证 Gitea 旧源码仓不能继续接收常规开发更新。
- [ ] 对照 stable feed 和公开发行记录，确认迁移源码仓没有改动既有安装包、updater 公钥、客户端 identifier、profile 数据路径或旧版更新入口。

**阶段通过条件**

日常开发只发生在 GitHub，Gitea 代码仓只读，发行用的 stable feed 与 OSS 资产继续可用。

## 阶段 10 单独验收双源发行和旧客户端过渡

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

只有以下各项全部通过，才能宣布源码仓迁移完成并按发行清单发布候选版本：

- [ ] 阶段 1 至 9 均有通过证据，GitHub 是唯一源码事实源。
- [ ] 完整历史扫描通过，许可矩阵及源码和安装包 notices 审阅通过。
- [ ] README、CONTRIBUTING、SECURITY、Issue/PR 模板、CI 和 GitHub 仓库保护均已验证。
- [ ] 干净公开克隆的构建与测试通过，未覆盖的支持平台检查有明确处理方式。
- [ ] GitHub 源码仓匿名可读且仓库链接无误，旧 Gitea 源码仓为只读。
- [ ] 若本次同时发布新版本，阶段 10 通过并另行满足[发行清单](./release-checklist.md)所有门禁。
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
