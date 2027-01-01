# Z-Pet Hatch Authoring Pipeline

> 状态：done
> 维护人：qzq
> 最后更新：2027-01-01（ZP-2027-0001：构包缺省上下呼吸与工具 0.3.6）
> 更新触发：冻结 App 内 Lab 产品入口，生成路线转向外部 Agent skill / toolchain；ZP-2026-0065 落地 alpha 归一化与 QA 阈值；Hatch 输入与包契约变化
> Verified: 2027-01-01
> Code-Anchor: `src/hatch/hatch-generation-task.ts#parseHatchGenerationTaskSnapshot`
> Code-Anchor: `src-tauri/src/commands/hatch_tasks.rs#hatch_task_get_status`
> Code-Anchor: `src-tauri/src/commands/hatch_tasks/reference.rs#read_hatch_create_request`
> Code-Anchor: `src-tauri/src/commands/hatch_tasks/action_plan.rs#validate_action_plan`
> Code-Anchor: `src/assistant/assistant-app-tools.ts#createAssistantAppToolExecutor`
> Code-Anchor: `ops/pi/app-tools.mjs#APP_CONVERSATION_SCOPE`
> Code-Anchor: `src/suite/pet-suite-package-manifest.ts#parsePetSuitePackageManifestJson`
> Code-Anchor: `src/suite/pet-suite-package-install-service.ts#createPackageInstallService`
> Code-Anchor: `src-tauri/src/commands/install_jobs.rs#submit`
> Code-Anchor: `ops/zpet-canonical-validate-core.mjs#createCanonicalValidator`

## 职责

> 2026-10-29 消费侧已落地：生成并安装的任务经 `suite_package_install` 提交 app-owned 安装 job 自动入库，无最终安装确认，也不切换当前桌宠；`pet_hatch_prepare_install` 只负责把成品投递到 inbox。控制台套组页现展示持久安装阶段状态，真实 WebView 已验收；细节见 [ZP-2026-0153](../../tasks/done/ZP-2026-0153-live-zpet-install-service.md)，决定见 [ADR 0010](../../KB/decisions/0010-live-zpet-install-without-confirmation.md)。authoring 工具链与运行时的分工不变：包仍是唯一产物边界，安装只做校验、资产落盘与套组追加。

`Z-Pet Hatch Authoring Pipeline` 负责把“用户想生成一只桌宠”的素材生产过程整理成可恢复、可检查、可打包的离线 authoring 工作流。

当前已落地的边界是：

```text
prepare run
  -> 归一化角色动作计划 / material prompts / jobs
  -> provider 生成 raw assets
  -> 背景移除 / normalize / final assets
  -> qa reports / contact sheet
  -> package .zpet
  -> status snapshot
  -> 主应用通过既有 .zpet 导入链路消费
```

它不属于主应用 runtime。当前 App 内生成入口由 Tauri native command 拥有任务目录和后台执行器：带 `generationPlan` 的任务走原生 Grsai，旧任务保留 CLI 子进程语义；主应用 renderer 只消费低敏 task snapshot、package review bytes 和已经生成并打包好的 `.zpet` portable suite package。

## 当前代码位置

创作工具链在独立仓库 `z-pet-tool`（Gitea `QZQ/z-pet-tool`）维护。0.3.6 让作者未指定动效的新包缺省为上下呼吸，并保留 0.3.5 的短片制页与 v4 构包。主应用只打包构包核心的白名单文件，实际捆绑的版本、提交、文件及摘要以[作者组件锁](../../../ops/authoring/zpet-tool-v2.lock.json)为准。由 Hatch 和通用组包共用的构包核心支持 interaction profile 合同 v2 和 `idleMotionStyle`，显式组装支持 `feedback-thinking` 作为 `user-feedback` 组的专用视觉槽。

- `bgremove/zpet_v2.py`：v2 构包共享核心——有界 interaction profile、trigger 绑定 / 路由推导、portable action group、确定性 archive writer（hatch 与通用装配器共用同一实现），以及 `zpet assemble` 的 authoring-config 装配器（ZP-2026-0152）。
- `bgremove/hatch.py`：`zpet-hatch` run folder、QA、package builder、task snapshot 的核心数据和文件编排；v2 构建块从 `zpet_v2.py` 导入，并支持 `prepare --package-version` 写入包内 `metadata.version`。
- `bgremove/hatch_cli.py`：`zpet-hatch prepare` / `generate` / `bgremove` / `qa` / `package` / `status` CLI 入口。
- `bgremove/zpet_cli.py`：`zpet` CLI。通用 `assemble` 生成纯图 v3 或短片 v4。`validate`、`package` 对这两版调用 canonical 校验，`doctor` 检查就绪状态。历史 v1 仍由外部工具的本地校验与转换入口处理。
- `tools/build_xiaoz_motion.py`：工具仓库的离线短片制页脚本，可用于自定义角色。生成透明 WebP 分页、短片描述、代表图与制作报告。
- `tests/test_hatch.py`、`tests/test_zpet_v2.py`：run manifest、敏感信息隔离、provider generate、background removal / final export、QA report、contact sheet、`.zpet` package builder、低敏 task snapshot、authoring config 装配与 canonical 校验交接的测试。
- `README.md`：当前工具链使用说明。

主仓库还提供 canonical 校验适配（ZP-2026-0152，Python 工具判定合法性的唯一入口）：

- `ops/zpet-canonical-validate-core.mjs` 与 `ops/zpet-canonical-validate.mjs` 复用应用的包解析、清单诊断和 v4 分页像素检查，输出版本化 JSON。`contracts/zpet-canonical-validation.v1.json` 定义结果，`ok` 为合法性判定，`issue` 为清单拒绝原因或像素错误。
- `npm run build:authoring` 通过 esbuild 产出自包含 `dist-authoring/zpet-canonical-validate.mjs`，内联 Node 侧 WebP 解码所需的 Photon WebAssembly，校验并镜像锁定文件，生成含 canonical adapter 与 `zpet-v2-assembler` 的 SHA-256 组件清单，再同步至 `src-tauri/resources/authoring/components/`。`npm run build` 会执行此步骤，Tauri 将资源根映射为 `authoring/`。native readiness 会核对组件版本和锁定文件，`skill_run` 在 Python、Node 与作者组件均就绪时注入资源路径。

内置制作 Skill 的 `scripts/assemble.py` 是受管 Python 适配层，接受已授权快照中的 PNG/WebP 或由创作工程暂存到本次构包目录的图片。短片需用内嵌声明，分页同样受输入及预算约束。脚本固定写入 `package.zpet`，强制调用随包 canonical Node validator，只在 `passed` 后交付成品。用户明确要求安装时，Agent 用导出路径调用 `suite_package_install({path})`，由宿主投递 inbox 并提交在线安装 job。详见 [ZP-2026-0158](../../tasks/done/ZP-2026-0158-skill-execution-and-pet-authoring.md)。

Windows 的包读取、inbox 投递和安装提交在授权前统一正规化路径分隔符，以兼容 canonical `\\?\` workspace 与 renderer 的 `/` 拼接；之后仍执行原有 scope、遍历/链接拒绝与载荷哈希检查。原生 Grsai 构包清空子进程环境时仅补回 Windows `SystemRoot`，供随包 Node 的系统随机数初始化使用；不依赖系统 Node/Python 或继承用户 provider 环境。

主仓库中的对应消费边界仍然是：

- `src/hatch/hatch-generation-task.ts`
- `src/suite/pet-suite-package-manifest.ts`
- `src/suite/pet-suite-package-bundle.ts`
- `src/suite/pet-suite-package-archive.ts`
- `src/suite/pet-suite-package-import.ts`
- `src/hatch/hatch-tauri-task-runner.ts`
- `src-tauri/src/commands/hatch_tasks.rs`：Tauri command facade 与 native task boundary 组合入口。
- `src-tauri/src/commands/hatch_tasks/`：Hatch task 本地模块目录，包含 executor、pipeline、snapshot、task root / path safety、reference staging、markers、package、cleanup、diagnostics 和测试分组。
- `src/console/suite-package-actions.ts`
- `src/console/suite-panel.ts`
- `src/lab/app.ts`：冻结的 App 内 Lab fallback，不作为当前产品入口

## Run Folder

`zpet-hatch prepare` 创建可恢复 run folder：

```text
run/
  zpet_request.json
  jobs.json
  prompts/
  raw/
  transparent/
  qa/
  final/
```

`zpet_request.json` 记录：

- suite / pet name、description、style；
- 默认 `neutral-minimal` 或显式 `role-action-plan` profile；
- action plan、稳定组/material id 与 prompt 映射；
- 参考图的包内相对路径、文件名、大小和 SHA-256；
- 非敏感 provider 配置，例如 provider id、API base URL、model、ratio、resolution、repeat count；App-created task 当前使用 `provider.id = "app-native-cli"` 表达执行形态由 Tauri native command 调起 CLI executor；
- run folder 内部目录的相对路径。

`jobs.json` 记录每个计划 material candidate 的：

- stable job id；
- 稳定 group/material id 及派生 slot id；
- prompt path；
- required / optional；
- active binding / gallery candidate；
- pending / running / completed / failed status、attempts；
- raw / transparent / final 输出相对路径；
- provider job / asset opaque id；
- 最小 repair 建议。

Run folder 不保存 API key、token、账号密码、作者本机绝对路径、`file://`、blob URL 或 Vite 构建 URL。

## Generate

`zpet-hatch generate --run-dir /path/to/run --resume` 读取 run folder 内的 `zpet_request.json`、`jobs.json`、参考图和每个计划 material prompt，通过工具链已有 provider client 生成 raw PNG，并把结果写入 `raw/*.png`。

Generate 阶段只把低敏状态写回 `jobs.json`：job status、attempts、provider job / asset opaque id、raw 输出相对路径和最小 repair 建议。它不把账号密码、API token、prompt 原文、provider raw payload、参考图本机原路径或 run folder 绝对路径写入 jobs manifest。CLI 凭据来自命令参数或 `ZPET_API_EMAIL` / `ZPET_API_PASSWORD` 环境变量；HTTP provider 需要显式 `--allow-insecure-http` opt-in。

## Native generation plan (ZP-2026-0158)

`generationPlan` is an optional native create input with `format: z-pet-generation-plan`, version 1. Existing runs without it retain the legacy CLI semantics; the host does not synthesize a new plan for an old run. Plan v1 pins a public provider ID, HTTPS endpoint, native credential reference, model, package version, explicit quality / pixel dimensions / transparent background / PNG format, the exact prompt for every action-plan material, ordered role-tagged references, and total/per-output request caps. The first route supports Grsai `gpt-image-2.5-sunburst`; other models fail explicitly rather than silently changing parameters. The API contract was rechecked on 2026-11-09 against the [official generate specification](https://qmy27nhsd9.apifox.cn/452409160e0.md) and [result query specification](https://qmy27nhsd9.apifox.cn/452409577e0.md).

The plan's `credentialRef` must resolve to exactly one saved AI connection whose ID matches the reference and whose provider is OpenAI-compatible with an HTTPS base URL on `grsai.dakka.com.cn` or `grsaiapi.com`. Native code checks this binding before submission and again before loading the referenced local secret for generation. Missing, duplicate, changed, or cross-provider configurations fail closed. This proves connection routing only; it does not prove the secret is valid or that the service will accept it.

For a chat generation-plan start, native code pins reference descriptors and SHA-256 before submission. The one-use `assistant_hatch_start_execute` command accepts only the current suite/task/request identity; it rechecks connection binding, source identity and hash, stages verified bytes, checks the resulting run hashes, then starts the managed pipeline. Changes to the saved connection or reference, or link replacement, reject execution; cancellation and restart discard pending references. Since ZP-2026-0196, an explicit user request with a clear plan executes directly without an application approval step. When paid scope details are missing or materially ambiguous, the Agent asks in ordinary chat before submission. The command is restricted to `pet-chat` by the shared IPC policy and native ownership checks. Legacy starts retain their existing contract.

Native staging copies at most four bounded PNG/JPEG/WebP references into the managed run and persists their order, role, hash and size. Original source paths and secret credential values are not in the run plan or public status snapshot. The host fingerprints the plan and rechecks plan/material prompt/reference bytes at status and execution boundaries. These hashes detect drift; they are not an OS sandbox or publisher signature. The API receives the ordered image array and the exact reviewed output prompt; it has no independent role parameter, so reference roles must also be expressed in that prompt.

Plan-aware runs use `hatch_tasks/grsai.rs` rather than the legacy PATH CLI. Native code reads the referenced credential, persists submission intent and attempt count before the single generation POST, and persists the opaque provider job ID before polling. A restart polls that ID; uncertain submissions without an ID are never automatically resubmitted. Cancellation stops local waiting and does not promise to cancel already consumed provider quota. Poll/download failures retain the job ID for recovery. After cancellation, `resume-submission` validates the submitted ID inside native storage and durably pins `resumeOnly` plus the target slot before clearing cancellation. This continuation can only query or download the already submitted job, even at an exhausted generation budget, and never submits a new generation request. A missing or uncertain ID is rejected without clearing cancellation. Provider IDs remain private. No provider raw errors, signed download URLs or secret values enter public status.

The transparent-PNG route validates the decoded alpha, normalizes near-transparent pixels and exports at most 2K WebP runtime assets while preserving the original raw image and recording actual decoded dimensions. Opaque or fully transparent output requires review; this route does not silently run a background-removal model. Each completed material is persisted before processing the next one. After interruption between image write and manifest update, only identical existing bytes may be reused. Native QA and the pinned managed Python/Node canonical assembler close packaging without a checkout, external Hatch CLI or model stack.

Target retry archives only that target's raw/transparent/final files under private `history/`; unrelated completed materials stay active. Old packages are archived and not returned as the repaired result, and stale cancel/pipeline markers are cleared before continuation. Plan-aware attempts retain their spent budget, and retry cannot enlarge it. A durable private pipeline request pins the target slot and retry starting stage; the native generator only visits that slot, including after restart. A legacy CLI with no slot-selection contract refuses scoped generation locally. Stage-only retries remain bounded: `rerun-qa` executes only QA and packaging, and `repackage` executes only packaging; missing images fail locally without falling back to generation, including after restart. Reprocessing or repackaging completed materials does not submit generation requests; starting a completed, reviewable package returns its existing snapshot. Public task snapshots continue to expose only low-sensitive progress, failure and package availability; full plans remain private native authoring data.

For candidate review, `pet_hatch_status.task.availableImages` returns only declared slot IDs, raw/final stage, SHA-256, bytes and media type (at most 16 images / 64 MiB checked per poll, with an explicit truncation flag). `authoring_attach_image({hatchTaskId, slotId})` resolves only an existing decoded native output, prefers final, and atomically copies it into the current author workspace with a content-addressed name. It never starts generation. This artifact can be read by the existing image tools and passed to `skill_run`; previous candidate copies survive targeted repair. Private task paths, provider URLs and arbitrary jobs paths are not accepted.

## Background Removal

`zpet-hatch bgremove --run-dir /path/to/run --resume` 读取 `jobs.json` 的 raw / transparent / final 相对路径，默认使用 `isnet-anime` 模型把 raw 图导出为 2K WebP transparent / final assets。

导出前会把 `alpha <= 阈值`（默认 8，`--alpha-threshold` 可配，0-255）的近透明像素归零，消除 rembg mask 在背景上留下的低 alpha 稀疏尾部与边框杂散点；归一化在缩放之后应用，保证导出字节内不存在不可见前景像素。通用 `zpet-bgremove` CLI 默认不做该归一化，保持原字节行为。

Bgremove 阶段会写回低敏 job 状态：`bgremove_attempts`、`transparent_exists`、`final_exists`、final 图片尺寸 / 体积 / 格式、normalize 策略（实际使用的 `target_max` / `format` / `alpha_threshold`）和下一步 repair 建议。成功后 `repair.suggested_action` 会推进到 `qa`；缺 raw 或处理失败时只写 `missing-raw-asset`、`background-removal-failed` 等粗粒度错误。它不写 run 绝对路径、provider payload、prompt 原文或凭据。

## Generation Profile and Action Plan

The legacy Tauri Hatch route accepts one reference image and an optional bounded `z-pet-action-plan` version 1 object; native `generationPlan` references follow the ordered contract above. Without an action plan, the native host writes the built-in `neutral-minimal` plan containing one idle group. An explicit `actionPlan` uses run profile id `role-action-plan`; the legacy 18-slot human preset remains available only through the external CLI's explicit `--profile xiaoz-human` selection.

The host DTO accepts a JSON object up to 48 KiB with 1–64 groups, 0–32 explicit routes, and up to 128 materials total. Every group contains at least one material, and idle materials count toward the total. It requires exactly one idle group with at least one required material. Group and material IDs are stable opaque identifiers. Each material supplies its own prompt, optional prompt title, and required flag. The plan carries group display name/description, behavior family, compatible visual slot, motion template, duration and return target. Unknown fields, duplicate identifiers, invalid family/slot pairs, unresolved route targets, and interaction profile references outside the plan are rejected before a run folder is created. TS, Pi worker, Rust host and the external Python tool use the same versioned structure. Host input limits apply before the wider CLI parser.

The native host derives jobs, prompt files and required coverage from `actionPlan.groups[].visual.materials`; it does not add a hidden preset. The normalized plan is persisted in the private run manifest so the external CLI can package the same IDs, display fields, behavior, material membership, and routes. Public task snapshots expose only low-sensitive summaries and do not include the prompts or full plan.

`interactionProfile.freeActivity` is optional: omission selects every planned `free-activity` group, an ID list selects the declared subset, and `[]` disables the scheduler route. This only changes route membership; planned materials still remain required unless the action plan itself changes them. The external tool validates the complete generated result with the main app's canonical package validator. This still-image path produces v3.

## Interaction Profile

`pet_hatch_start` 的可选 `interactionProfile` 参数与 `zpet-hatch prepare --interaction-profile <json>` 接收同一份有界角色化互动设定（ZP-2026-0083）。三层校验（Node worker `ops/pi/app-tools.mjs`、Rust broker `src-tauri/src/commands/hatch_tasks/interaction.rs`、工具链 `bgremove/hatch.py`）以及 WebView snapshot parser 使用版本化共享 fixture `contracts/hatch-interaction-profile.v2.json`（工具链仓库保留同路径副本）：

- `relationship`：规范化后 ≤200 个 Unicode scalar values 的关系 / 边界摘要。显式 Unicode 空白词表折叠为 ASCII 空格；C0/C1 控制字符（含换行和 tab）在规范化前拒绝，规范化文本继续检查低敏禁用片段；
- `upperBodyClick` / `lowerBodyClick`：`greet | observe | head-pat | shy | phone-call | angry | confused | smug | none`，只允许映射到当前计划中可用的动作组（`none` 表示该触发不绑定）；
- `freeActivity`：可选的稳定 action-group ID 去重子集；默认使用计划中的 `free-activity` 动作组，显式列表中的 `rest-phone`、`rest-tiptoe`、`rest-popsicle`、`rest-looking` 只作为 legacy opaque group IDs，不是 visual slot 或 runtime mode；显式空列表表示禁用 scheduler 空闲池；
- `forbiddenStates`：`shy | star-eyes | singing | crying | angry | happy | sleepy | smug | confused` 的非空去重子集，对应 AI 触发 token 会被解绑。

未知字段、超长文本、未知枚举、重复项以及"路由指向同 profile 禁用的状态"会被拒绝，任务不创建。profile 在 prepare 时持久化进 `zpet_request.json` 的 `pet.interaction`；slot 集合与生成 prompt 不因 profile 改变——profile 只决定包内 action routes 与绑定。profile 未提供时沿用默认公式（上半身点击摸头、下半身点击害羞），并在安装预览中以 `interaction-defaults-applied` 风险码明示。

`contracts/hatch-interaction-parity.v2.json` 冻结相同输入与规范化输出，TS、Node worker、Rust 与独立 Python toolchain 都运行该矩阵（包括缺失、null、Unicode 空白、quoted whitespace、C0/C1、未知字段/token、重复项、冲突、敏感文本以及 200/201 个 emoji 的长度边界）。持久化 manifest 在 status、pipeline 启动和每次 executor 调用前重新校验；无效 profile 显式失败，不写回已有任务数据。WebView snapshot 与 `.zpet` manifest 在解析边界拒绝无效 profile。

## QA

`zpet-hatch qa --run-dir /path/to/run` 输出：

```text
qa/contact-sheet.png
qa/asset-review.json
qa/slot-coverage.json
qa/run-summary.json
qa/interaction-profile.json
```

`interaction-profile.json` 记录 origin（`hatch-profile` / `hatch-default`）、请求的 profile、逐 token 的 applied 路由（含 `source: profile | default`）与 unapplied 原因（如目标 slot 素材不可用），是"绑定确实被应用"的结构化证据，不依赖 prompt 文本。

当前 QA 检查：

- required slot 覆盖；
- final 素材是否存在；
- PNG / WebP 格式；
- 尺寸上限；
- alpha channel；
- 全透明 / 全不透明；
- transparent bounds 是否贴边（以 `alpha > 阈值` 的像素为前景，默认阈值 8，与 bgremove 归一化默认一致，`--alpha-threshold` 可配；`asset-review.json` 会记录本次使用的阈值）；
- raw / transparent / final 输出路径是否可从 job 追溯。

QA 只检查文件与几何事实。角色一致性、画风稳定性和动作语义是否正确仍需要人工或更高层 Agent review。

## Package Builder

`zpet-hatch package --run-dir /path/to/run --output /path/to/MyPet.zpet` 会重新运行 QA，只有 required active slots 全部通过 blocking 检查时才写包。

当前 `.zpet` zip 包写入：

```text
manifest.json
assets/*.webp
assets/*.png
thumbnails/preview.webp
```

Hatch 纯图生成路径的 `manifest.json` 使用主应用的 `.zpet` v3 schema，`actionGroups` 独立使用 v2。旧 v1/v2 输出由 legacy converter 处理。成品字段如下。

- `format: "zpet"`；
- `version: 3`；
- package `metadata`，包含公开 id、name、author、version 和 description；
- suite name；
- `schedulerConfig`；
- package `appearanceRefs`；
- `actionGroups: { version: 2, groups: [...] }` 便携形态：`source: "imported"`、active lifecycle、behavior（state group / trigger / duration / returnTarget）与 visual materialPool（package asset ref）；`rest-phone` 等内置名称继续作为稳定 opaque action-group ID，组的 `stateGroupId` 为 `free-activity`、`visual.slotRef` 为 `free-activity`；
- `actionRoutes: { version: 1, routes: [...] }`，由有效绑定推导：单目标 token 产 single 路由，`scheduler.free-activity` 产空闲池 pool 路由，未绑定 / 禁用 / 无目标组的 token 不产路由；组内 `triggerRef` 由路由回填；
- 可选 `interactionProfile` 摘要块：`origin`（`hatch-profile` / `hatch-default`）、`relationship`、`forbiddenStates`，仅供安装预览展示绑定来源，路由本体以 `actionRoutes` 为准；
- `galleryItems`；
- package asset metadata，包括 path、mime、size，不包含 portable `sha256`。

历史 v1 包中的 `triggerBindings` 字典与悬空的 `ai.presence.thinking -> feedback-thinking`（无对应生成槽）不再写入；旧 v1 包仍走 `ops/convert-legacy-zpet.mjs` 转换路径。包内 asset path 必须是 `assets/...png` 或 `assets/...webp` 相对路径。`thumbnails/preview.webp` 是由 QA contact sheet 派生的可选审阅缩略图，不进入 manifest `assets`，也不会作为 runtime 素材安装。package builder 不写作者本机绝对路径、`imageSrc`、gallery `src`、suite id、本机 asset store id、`file://`、blob URL、Vite hash URL 或凭据。

## 通用构包（zpet assemble）

`zpet assemble` 从已有透明立绘与可选短片分页构建可安装的 v3 或 v4 包。

- 输入是 `zpet-authoring-config` v1 JSON：必填 `metadata.name/version`；传统 `images` 模式按图片键推导组并要求 `idle`；显式模式使用 `assets`（asset ID → PNG/WebP 路径）、`actionGroups`（稳定组 ID、display、behavior、visual.materials）和可选 `actionRoutes`，以支持显式组身份、多素材池与行为配置。显式组必须恰有一个 idle，所有 assets 必须被素材池引用；`interaction.freeActivity` 按稳定组 ID 选择 scheduler pool，空数组表示空池。根字段 `idleMotionStyle` 省略或设为 `vertical` 时写入包内 `suite.idleMotionStyle` 为上下呼吸（自 z-pet-tool 0.3.6 起），显式 `sway` 省略该字段以保持呼吸轻摆；未知值产生字段级配置错误。该逻辑由显式组、传统图片组与 Hatch 包构造器共用的 v2 suite builder 处理。可选有界 interaction profile、persona / lore（`knowledgeSkill`）/ avatar 透传字段。
- 显式组内至少有一个素材，所有动作组合计最多 128 个素材引用。一个自由活动组可以容纳 19 张共用行为的表情。
- v2 suite / 路由 / 组由 `zpet_v2.build_v2_suite` 构造——与 hatch package builder 同一实现，不允许出现第二种 v2 方言。带显式 profile 的包沿用 hatch 来源词表写 `interactionProfile.origin: "hatch-profile"`；无 profile 的作者包不写该摘要块（词表属于 hatch 合同，路由本体以 `actionRoutes` 为准）。
- Python 检查作者输入，临时包由 canonical 校验适配判定。通过后原子提交输出，默认拒绝覆盖。失败移除候选，`zpet-assemble-report` v1 保留验证结果。适配缺失时报告 `canonical-validator-missing`。显式使用 `--no-canonical-validation` 输出标记为 `skipped` 的候选包。
- `zpet validate` 校验 v3/v4 包，`zpet package` 校验并打包已有 v3/v4 目录。`zpet doctor` 报告 Python、Pillow、Node、canonical 适配以及可选 rembg 的就绪状态。

主仓库侧适配与构建入口见“当前代码位置”。跨仓验收（Python 装配 → 真实 canonical 适配通过 → `ops/check-zpet-package.mjs` 独立投影断言 → 篡改悬空路由被拒且产物删除）记录在 [ZP-2026-0152](../../tasks/done/ZP-2026-0152-zpet-v2-package-assembly-convergence.md)。

### 短片制页与构包

外部 `z-pet-tool` 的制页脚本接收对齐后的透明帧序列或本机视频。视频输入需要 FFmpeg，脚本抽帧并舍弃声音。整段使用固定画布和对齐基准，静息衔接还以实际静息图检查首尾及相邻帧。输出为分页 WebP、`clip.json`、代表图与制作报告。翻牌演出允许首尾不同。播放器规格、文件与展开预算见 [v4 短片协议](./pet-clip-package.done.md)。

通过 `zpet assemble` 构包时，在 `zpet-authoring-config` v1 根级写 `clips`，在显式 `actionGroups` 的 `visual.materials` 内写 `clipRef`。外部 CLI 接受内嵌对象或工程内的 `clip.json`，页路径相对声明所在文件。受管 `scripts/assemble.py` 只接受内嵌对象和本次授权的分页输入。构包器将分页路径换为包内资产键，带片时写 v4，并在 `clipBudget` 报告立绘与分页数量、字节数和解码及轮廓预算。保留旧静息图摘要时，报告可提示待重新适配。

手写成品时在 `manifest.json` 顶层设 `version: 4`，写入 `suite.clips`，`pages` 使用顶层 `assets` 的键。素材绑定放在 `suite.actionGroups.groups[].visual.materialPool.materials[].clipRef`。先以 canonical validator 检查目录，再用 `zpet package` 打包或通过支持目录输入的安装入口交付。已有归档可用 [zpet-to-directory](../../../ops/zpet-to-directory.mjs) 无损展开，保留原清单、立绘和分页。

## Task Snapshot
`zpet-hatch status --run-dir /path/to/run --package-output /path/to/MyPet.zpet --json` 输出 App 可消费的低敏任务快照：

```text
z-pet-hatch-task-snapshot v1
```

当前 snapshot 只表达稳定任务语义：

- `status`：`queued` / `running` / `needs-review` / `failed` / `cancelled` / `completed`；
- `phase`：`prepare` / `generate` / `qa` / `package` / `import` 等粗粒度阶段；
- required slot 覆盖与 asset 覆盖；
- QA 阻断失败原因、slot id 和 retry action；
- 可选 `interaction`：profile 存在时为请求设定的 bounded 投影（origin + 五个决策字段），QA 完成后合并 `qa/interaction-profile.json` 的 origin / appliedRoutes / unapplied 摘要（native 与 CLI `status` 一致）；
- `.zpet` package 是否可审阅、是否包含 preview，以及不含路径语义的 opaque package artifact id；
- 中间产物清理策略。

Snapshot 不暴露 run folder 绝对路径、`.zpet` 文件路径、prompt 原文、provider raw payload、API key、账号密码、`file://` 或 blob URL。

主应用的 `src/hatch/hatch-generation-task.ts` 拥有 renderer-facing contract 和 parser。它只解析 `z-pet-hatch-task-snapshot` v1，未知 format、version、status、profile 或 retry kind 会被保守拒绝或过滤。控制台后续生成任务 UI 应依赖该 contract，而不是读取 z-pet-tool 的 run folder 内部文件结构。

当前主应用还提供受限 native task adapter：

```text
src-tauri/src/commands/hatch_tasks.rs
  -> facade / command diagnostics / opaque taskId dispatch
src-tauri/src/commands/hatch_tasks/
  -> executor.rs / pipeline.rs / snapshot.rs / task_root.rs
  -> reference.rs / markers.rs / package.rs / cleanup.rs / diagnostics.rs
  -> interaction.rs (interaction profile 校验与 bounded 投影，ZP-2026-0083)
  -> hatch_task_create(request)
  -> hatch_task_execute(taskId, stage=generate|bgremove|qa|package)
  -> hatch_task_start_pipeline(taskId)
  -> hatch_task_get_status(taskId | runDir, packageOutput?)
  -> hatch_task_retry(taskId, retryKind?, slotId?, packageOutput?)
  -> hatch_task_open_package(taskId)
  -> hatch_task_cancel(taskId)
  -> hatch_task_cleanup(taskId | runDir, packageOutput?)
  -> returns z-pet-hatch-task-snapshot v1 JSON

src/hatch/hatch-tauri-task-runner.ts
  -> invokes hatch_task_create
  -> invokes hatch_task_execute
  -> invokes hatch_task_start_pipeline
  -> invokes hatch_task_get_status
  -> invokes hatch_task_retry
  -> invokes hatch_task_cancel
  -> invokes hatch_task_cleanup
  -> parses snapshot through src/hatch/hatch-generation-task.ts
```

Create adapter 只在调用方给定的任务根下分配 `<task-id>/run`（控制台用 application support 的 `hatch-tasks/`；助理经 `pet_hatch_start` 启动的任务由当前工作区的创作工程 `projects/<id>/hatch/` 承接，ZP-2026-0181），写入可被 status adapter 读取的 queued run manifest / jobs manifest / prompt placeholder，并返回 task snapshot。Lab 通过 Tauri dialog 选择本机参考图时，renderer 只在 create request 中临时传入 source path；native 会校验图片类型、拒绝 symlink、限制体积、复制到私有 `run/reference/`，并只把 display name、MIME、size 和 SHA-256 摘要返回到 snapshot。Create adapter 不启动 provider、不读取凭据、不调用生成 API、不执行 QA/package，也不把 run dir 或参考图原始 source path 暴露给 renderer-facing snapshot。后续 status / cleanup 通过 opaque `taskId` 回到 native task root；签名中保留的旧 `runDir` 分支也必须由 `resolve_managed_hatch_run_dir` 解析为 App 管理的 `hatch-tasks/<task-id>/run`，不能指向任意外部 CLI run folder。

Status adapter 只读取 `zpet_request.json`、`jobs.json`、`qa/slot-coverage.json`、`qa/run-summary.json`、可选 package / preview 存在性、App 私有 pipeline-state marker、progress marker 和 cancel marker，不启动生成进程。Execute adapter 是当前最小执行器适配层：只允许通过 opaque `taskId` 执行 `generate`、`bgremove`、`qa` 或 `package`，默认调用可配置的 `zpet-hatch` CLI，把 package 写入 App 私有 task 目录并继续只返回 snapshot。Start-pipeline adapter 会通过 opaque `taskId` 启动 App 私有后台线程，按 `generate -> bgremove -> qa -> package` 顺序复用 execute stage boundary，并立即返回 snapshot；renderer 后续只通过 `hatch_task_get_status(taskId)` polling 观察低敏粗粒度 stage。`generate` 阶段可以从现有本机 AI credentials file 读取 Hatch 专用 refs：`hatch-provider:email` 与 `hatch-provider:password`，只在启动 `zpet-hatch generate` 子进程时注入为 `ZPET_API_EMAIL` / `ZPET_API_PASSWORD` env；如果本机凭据文件不存在，CLI 仍可使用宿主环境变量 fallback。native 命令不接收 renderer 传入的明文凭据、run dir、provider payload 或 package output；这些 Hatch 专用 refs 也不得进入 renderer-facing snapshot、run manifest、jobs 或 `.zpet`。如需使用 HTTP provider，宿主环境必须显式设置 `ZPET_HATCH_ALLOW_INSECURE_HTTP=1`。`generate` / `bgremove` 执行时 native 会把 App 私有 cancel marker 与 progress marker 路径作为 CLI 控制文件传入；CLI 只写低敏 stage、slot 计数、provider pending/completed/total 计数和短消息，不写 run dir、prompt、provider payload、provider job id、asset id 或凭据。`generate` 会在 provider polling 间隔 cooperative 检查取消；`bgremove` 会在单张图处理边界检查取消。Retry adapter 只做受限状态修复：`retry-slot` 会把目标 slot job 重置为 pending 并清理 QA 输出，`rerun-qa` 会清理 QA 输出，`repackage` 只清理可再生 package preview；它不启动 provider、不读取凭据、不直接执行 QA/package。Open-package adapter 只允许通过 opaque `taskId` 读取 App 私有 task package，返回 `hatch-package-*` opaque id 和 package bytes，不返回 `.zpet` 本机路径。Cancel adapter 通过 opaque `taskId` 写入 App 私有 cancel marker；status / execute / start-pipeline 会把该 marker 或 CLI cancelled job 解析为 `cancelled` snapshot。native executor 会用 spawn / wait loop 轮询 cancel marker；取消时会 best-effort kill 当前 CLI 子进程，并阻止后续 stage 继续执行。Cleanup adapter 只执行白名单清理：删除可再生 `raw/`、`transparent/` 和 `qa/package-preview.webp`，保留 `zpet_request.json`、`jobs.json`、`final/`、QA JSON / contact sheet 和 `.zpet` package。Native 命令会拒绝相对 run dir、symlink run file / transient directory、逃逸 run dir 的内部文件、symlink pipeline-state / progress / cancel marker 和非 `.zpet` package path；失败诊断只记录 command、duration 和 errorKind，不记录 run dir 或 package path。

## 与主应用 Runtime 的边界

Runtime、scheduler、orchestrator、image manager 和 renderer 不理解 hatch run folder。

它们只消费导入后已经进入 suite library / asset store 的运行时投影：

```text
.zpet
  -> suite package import
  -> installed asset store
  -> suite library
  -> appearance refs / action groups / trigger bindings
  -> runtime-facing image URLs
```

因此，`src/runtime/`、`src/asset-store/pet-image-manager.ts` 或当前主应用 renderer 不应直接引用 z-pet-tool 工具链。

## 与 App 内入口的关系

当前产品路径是聊天助理显式调用 bundled `zpet-character-production` Skill，通过 typed app tools 与受管 Python 组装已有图片，或启动原生生成计划，再经 Inbox 把成品提交给 app-owned 在线安装 job；合法包校验通过后自动加入套组库，不经过安装确认。控制台桌宠套组面板只提供 `.zpet` / `.zip` 桌宠包导入，Agent / CLI 仍可通过 Inbox 或底层安装服务交付合法包目录。App 内 Lab 是冻结的历史 fallback，不是当前生成产品入口；其完成包同样提交统一 job。

控制台安装入口通过既有 `PetSuitePackageImporter` / `.zpet` 导入链路消费 `zpet-hatch package` 产物。助理生成入口通过 native task facade 执行生成；两者的 renderer 都不读取 hatch run folder，也不直接调用 z-pet-tool 工具链。

在线安装入口使用统一 job：

```text
select or deliver package
  -> app-owned job snapshots payload and validates the canonical package
  -> main WebView installs assets and appends the suite
  -> suite library refreshes while the active suite stays unchanged
```

控制台套组页在接受 job 后展示持久阶段状态；preview / summary 可以辅助查看成品，但不是安装门禁。Persona 与 lore 使用 ADR 0010 确认的统一内容策略导入新套组，仍按现有净化规则剥离私人记忆和凭据。安装不激活新套组，也不停止正在工作的 AI。实现与验收见 [ZP-2026-0153](../../tasks/done/ZP-2026-0153-live-zpet-install-service.md)。

历史 Lab 的“生成桌宠”表面曾可通过 `HatchGenerationTaskRunner` 创建 queued task、展示 task snapshot 摘要，并通过 opaque `taskId` 刷新、启动后台生成流程、cancel、retry 或 cleanup。该 UI 代码当前冻结保留为开发 fallback / 历史验证入口，不再作为产品入口继续开发；右键菜单、聊天态菜单和控制台侧边栏都不暴露 Lab。

即使保留 fallback，Lab 也不直接理解 prompt 细节、背景移除算法、QA 规则、provider 私有协议或 run folder 结构；它只调用稳定 task runner interface，并只展示低敏 task snapshot / package summary。App 内 Lab 继续冻结；当前聊天 Skill 路线见上方 native generation plan 与受管构包说明。外部 Agent 仍可调用独立工具链生成 `.zpet`。历史路线取舍见 `docs/development/deferred/2026-06-10-hatch-skill-and-mcp-route.md`。

## 公开图片素材与裁切

完整聊天可把公开资料和图片接进现有作者工具。先从 `web_search` 找角色资料页，再用 `web_fetch` 提取带实际来源的候选。用 `image_import` 提交同一任务观察到的图片和最终页面 URL，或用户明确给出的图片 URL。返回 `artifactPath`、`provenancePath`、SHA-256、尺寸与格式。没有合适候选时，回报可验证的查找结果。

`view_image` 可在视觉路线查看导入品或裁切品，用户对内容有特定问题时也可交给已配置的 `analyze_image`。`image_crop` 把授权图片裁为新文件，回执保留来源图片、区域，以及输入和输出的 SHA-256。生成计划可使用审阅过的助手工作区参考图。已有可用的透明 PNG/WebP 可直接用 `skill_run.inputs` 交给内置作者脚本，受管组包返回文件和 canonical 验证回执。需要安装时继续沿 Inbox 与应用安装任务交付，只有真实 commit 状态表示安装完成。公开图片的网络、只读和文件约束见 [助理工作空间架构](../ai/companion-assistant-workspace.done.md#日常工具)。

## 制作知识与分发

2026-10-31 起，通用制作方法和画风母版唯一编写源是 `.agents/skills/zpet-character-production/`，入口按六块按需路由。`z-pet-tool` 继续拥有可执行工具和参数契约，作为可替换实现，不再拥有公共画风母版。工程约定的唯一正文是 `docs/product/桌宠创作工程规范.md`，同步时投影为 `references/project-structure.md`；repository-only 导航不进入分发。

- `npm run skills:sync`：生成工程 reference 与 route JSON 的可读 Markdown，并同步应用 `src-tauri/resources/skills/zpet-character-production/`。统一 skill 名称为 `zpet-character-production`、应用 ID 为 `builtin/zpet-character-production`，保留研究 sidecar 声明并附应用宿主读取说明。
- `npm run skills:check`：只读检查同源内容、引用、大小与来源回执；`docs:check` 同样执行。
- 显式追加 `--personal-dir <skill目录>` 或 `--tool-dir <工具仓库>` 可同步/检查外部分发；个人 `references/personal-environment.md`、UI 元数据和未管理文件保留，私人位置不写入公共来源。
- `production-sync.json` 保存版本、源相对路径和内容 hash。派生文件不手改；改源后重新同步。JSON route 是元数据主源，`route.md` 是供应用有界 reader 使用的生成视图。首次接入已有目录前先审阅并保存原文件，再明确采用公共版本；有回执后，新增管理路径若与未管理同名文件内容冲突会拒绝整批写入，未知文件不会被静默接管。
- 同步范围包含官方 `scripts/`（`.mjs/.js/.py`）与可选 `assets/`：资源限 UTF-8 JSON/text/Markdown 和 PNG/WebP/JPEG，图片每文件最多 8 MiB，其他文件沿用 256 KiB 预算，资产总计最多 64 MiB。图片先核对格式头，文本资产检查私人绝对路径与 JSON 合法性；源及目标链接拒绝。app/personal 分发逐文件记录 hash、检查 drift 与未知同名冲突，外部 tool 目标仍只接收画风资料，不复制脚本、资产或私人环境。

本地 Agent 读本地工具适配。应用 Agent 用 typed tools 和 `skills_read_reference`。单参考、多参考、可选模型、构包校验与 persona/lore 输入能力在各自适配中说明。`--style` 记录不等于 prompt 母版已执行，现有 App Hatch 也不承诺执行每条归档画风。

`.zpet` 仍不承载可执行 Skill 或研究 sidecar；桌宠通过现有 skill registry 使用制作能力。已有图像生产、旧素材迁移与工具能力扩展各自按请求和任务推进。

### 制作方法维护

制作与续作使用公共 `zpet-character-production` 入口。维护者也直接修改同一核心：画风看 `references/art-style-routes.md` 和 `references/styles/`，角色上下文看 `references/character-context.md`；不另设同义的画风或角色上下文维护 Skill。

- 画风修改保持指纹、母版、参考图用途、模型证据和验收一致；保留候选状态与实测范围，未知历史保持未知。路线外观选择不推广为所有画风的限制，原始参考图片和私人证据位置不进入公共分发。
- 角色上下文维护遵守 [ADR 0008](../../KB/decisions/0008-character-context-research-sidecar.md)：研究 sidecar 不成为运行时输入，persona、lore 与互动各自按现有契约保存。保留声明、模板和边界检查，不把来源 lore 复制到代码或公共测试来演示格式。
- 改公共源后运行 `npm run skills:sync` 与 `npm run skills:check`，有配置的个人和工具分发同时显式检查；正文、生成副本和 JSON 投影不分头编辑。
- 交付前运行 `npm run docs:check`、`node ops/check-character-context-boundary.mjs` 和 `git diff --check`；有代码改动时按仓库门禁补相应测试与构建。持久能力边界变化同时更新对应产品/架构正文。

应用与个人环境统一使用 `zpet-character-production` 身份；应用 `builtin/zpet-character-production` 是同一 Skill 的安装副本，附宿主适配，不是第二套制作逻辑。旧 `hatch-pet` 入口与资源目录退役，不设置同名兼容 Skill；应用内置入口优先，避免外部同名副本重复加载。个人本机位置、provider 与私有配置留在个人适配，不进入应用分发。全仓库的 `z-pet-doc-routing` 负责领域文档选择，职责独立。无调用方的纯跳转兼容页直接删除。

## 执行形态决策

当前 App 内 Lab 产品入口已冻结。独立 `zpet-hatch` CLI 仍是外部 Agent 工具链入口；App 对已有图使用随包作者组件，对新的 `generationPlan` 使用原生执行器。旧 run 保留原有 CLI 执行语义，不静默改写。当前不扩展 App 内 Lab 任务 UI、长期驻留 sidecar 服务或 MCP 平台。

2026-09-27 起（ZP-2026-0081 Phase 4），"外部 Agent skill"工作流最初以内置 `hatch-pet` 落地；2026-10-31 按维护者要求合并为统一的 `zpet-character-production` Skill，随应用发布在 `src-tauri/resources/skills/zpet-character-production/SKILL.md`，不再保留旧独立入口。正文由公共制作核心生成，应用适配描述生成、QA、打包与安装工具工作流，默认 explicit 调用且不受外部全局 Skill 源开关影响。Skill 在生成前要求审阅角色化的点击、空闲与 AI 情绪含义，避免把性别、身体区域或“可爱”直接推导为摸头 / 害羞。对于已有 IP、角色或背景故事的桌宠，`zpet-character-production` 按需读取 `references/character-context.md`，把来源事实、适配决策、persona、lore 和 interaction profile 分开，产出可审阅的 context packet；当前 `pet_hatch_start` 只结构化接收 interaction profile，不能把任意 persona / lore 文本伪装成已写入包。项目操作与历史问题由另一个 bundled `zpet-guide` 入口按需读取其 `references/` 文档。桌宠助理经 typed app tools 消费现有 Tauri task facade，不让 Skill 直接读取应用私有状态：

- `pet_hatch_start`：pet-chat 前端执行器自动领取请求并调用既有 `hatch_task_create` + `hatch_task_start_pipeline`，只向模型回 opaque `taskId` 与初始状态；2026-09-28 起（ZP-2026-0083）接受有界 `interactionProfile`（关系摘要、上下半身点击路由、空闲行为池、禁用 AI 状态），三层同词表校验后由 create adapter 持久化进 run manifest；
- `pet_hatch_status` / `pet_hatch_cancel`：Rust 本地执行，经 root-explicit 桥接助手（`hatch_tasks.rs` 的 `app_tool_*`，任务目录解析含逃逸防护）返回低敏 snapshot 投影（taskId / status / phase / petName / interaction / progress / failure / artifact / availableImages / availableImagesTruncated / retryActions），不带 run dir、prompt 或 provider payload。native 与 Pi worker 同步接收完整十一字段；`retryActions` 最多 16 条，仅允许 `retry-slot` / `resume-submission` / `rerun-qa` / `repackage`。前两类仅含 id、kind、slotId，id 必须为 `kind:slotId`；后两类仅含 id、kind，id 必须等于 kind；未知字段和 provider job ID 均拒绝。列表只描述可用续作入口，不授权或启动重试；
- `pet_hatch_prepare_install`：校验任务 `package.zpet` 后经 assistant inbox 投递，返回 requestId / SHA-256；后续 `suite_package_install` 将成品提交 app-owned job，校验成功即自动加入套组库。`suite_package_inspect` / `suite_package_preview_install` 如保留，只提供可选只读摘要；不再要求 preview fingerprint 或安装确认。安装与切换 active 保持分离。

`character-context.md` / `.json` 作为研究与编写阶段 sidecar 保留，不存在应用内 parser/compiler，也不随 `.zpet` 导入。persona / lore 由作者映射到既有字段并采用 ADR 0010 的统一在线导入策略；不引入作者资料、私人记忆、凭据或权限。此 sidecar 指研究证据，不是下文讨论的长驻 executor 服务，契约见 [Character Context 架构](../ai/character-context-sidecar.done.md) 与 [ADR 0008](../../KB/decisions/0008-character-context-research-sidecar.md)。

生成任务继续使用现有 `hatch_tasks` 的取消、状态、低敏 snapshot 和 package 产物边界；z-pet-tool（独立外部仓库）仍是 authoring 工具链，不被前端 runtime 依赖。对没有图像连接或依赖不满足的用户，失败经 status snapshot 的 `failure` 如实上报，不伪造生图成功。

interaction profile 只决定包内 action routes 与绑定来源，不改变 slot 集合或生成 prompt；点击路由词表有界（只能指向既有 action group），词表之外的反应（如敬礼、全新动作）仍超出当前契约，Skill 需如实报告为不支持，而不是靠描述文本承诺。

原因是当前稳定契约已经足够覆盖 `.zpet` authoring 输出与 App 导入边界：

- renderer 只持有 opaque `taskId`，不持有 run dir、package output、prompt 或 provider payload；
- native command 负责 App local data task root、cancel marker、progress marker、pipeline-state marker 和 package bytes 读取；
- CLI executor 负责 generate / bgremove / qa / package 的工具链事实，并通过文件 manifest 输出可恢复状态；
- App 导入链路只消费 `.zpet` package summary、contact sheet preview 和 suite package bytes。

短期不新增 sidecar 协议、端口、本地服务生命周期、provider 原始事件流或 App 内 authoring 页面。后续如果要替换为 sidecar 或 MCP，应保持 `.zpet` package、slot profile、可选预览和 app-owned 安装 job 边界不变。Sidecar / MCP 只能移动或辅助 authoring executor 的执行位置，不能让 renderer 直接读取 run folder、provider payload、prompt 原文、明文凭据或 `.zpet` 本机路径。

引入 sidecar 前至少需要满足：

- 有必须跨多个任务复用的长驻资源，例如模型进程、provider 连接池或远程队列 session；
- 能定义本机服务生命周期、崩溃恢复和版本兼容策略；
- 能继续通过同一低敏 snapshot contract 表达进度与失败；
- 能证明相比当前 native 后台线程 + CLI executor，复杂度换来的收益足够明确。

## 核验范围与历史验证

2026-10-07 核对主仓库 task facade、snapshot parser、typed app tools、canonical v2 package parser 与产品入口说明；共享 interaction fixture 已由 ZP-2026-0109.4 验收。本仓库的 code anchors 只覆盖本仓库消费边界，独立工具链的版本和测试回执需在 `QZQ/z-pet-tool` 中核对，不能以本文日期推定其最新测试结果。

v4 作者配置、手写包和像素校验的跨仓验收由 [ZP-2026-0231.6](../../tasks/done/ZP-2026-0231.6-portable-clip-packages.md) 记录。

以下为各阶段落地时的历史验证范围；保留当时命令、用例和日期，不把旧计数当成本次重跑结果：

- `uv run pytest tests/`（z-pet-tool 独立仓库），覆盖 hatch run manifest、interaction profile 校验与高冷男性 / 非人形角色路由回归、敏感信息隔离、provider generate、background removal / final export、QA（含 `qa/interaction-profile.json` 应用报告）、`.zpet` v2 package（actionGroups v2 + actionRoutes + interactionProfile 来源块）和 task snapshot 测试；fixture parity 矩阵覆盖 Unicode 空白、控制字符、未知 token、重复项、超长值和冲突路由。
- `npx vitest run ops/pi/app-tools.test.mjs`（48 通过），覆盖 worker 层 `interactionProfile` 参数校验（未知字段 / 超长 / 冲突拒绝）与 inspect / preview / status 结果校验。
- `cargo test --lib`（2026-09-28，408 通过），覆盖 native `hatch_task_create` 的 interaction profile 持久化与非法 profile 拒绝、snapshot `interaction` 投影与 QA 报告合并，以及 app tool broker 的参数解析 / HostRequest 携带 / 结果校验器。
- `npx vitest run src/assistant/assistant-app-tools.test.ts`（14 通过），覆盖 `runHatchStart` 透传 profile、hatch v2 manifest 经 sanitize → inspect → preview 的互动路由与风险码全链路。
- `npx vitest run src/hatch/hatch-generation-task.test.ts`（13 通过），覆盖 snapshot `interaction` 解析、默认 origin 不冒充 profile、relationship 低敏检查。
- `npm run docs:check`、`npm test`、`npm run build`，覆盖文档健康、主应用全量测试与生产构建（2026-09-28 验证时另含当时的子模块指针检查）。
- 使用临时 `.zpet` smoke，通过主应用 `parsePetSuitePackageArchive` 解析工具链生成的 package（v2 升级后以 manifest fixture 全链路测试复验）。
- `npx vitest run src/hatch/hatch-generation-task.test.ts src/console/suite-panel.test.ts`，覆盖 Hatch task snapshot parser / summary / retry / cleanup contract，以及控制台 Hatch 安装入口继续使用同一 required slot profile。
- `npx vitest run src/lab/app.test.ts src/hatch/hatch-generation-task.test.ts src/hatch/hatch-tauri-task-runner.test.ts`，覆盖 Lab 生成任务创建、刷新、generate -> bgremove -> QA -> package 顺序执行、从中间阶段恢复、cancel、retry、cleanup 的 runner 接线，Hatch provider 凭据保存 / 清除，以及不向 renderer 暴露 run dir 的 taskId 操作边界。
- `cargo test commands::hatch_tasks`，覆盖 native `hatch_task_create` 的参考图 staging 与低敏 snapshot、`hatch_task_get_status` 对 packaged / failed / cancelled run 的 snapshot 输出、`hatch_task_execute` 对 generate / bgremove / QA / package 阶段的私有 task artifact 写入和 QA 阻断 snapshot 回收、`hatch_task_open_package` 的私有 package 读取、`hatch_task_cancel` 的 cancel marker、`hatch_task_cleanup` 的白名单清理、symlink 拒绝和低敏失败诊断。
- `cargo test commands::hatch_tasks::tests::hatch_task_create_prepares_queued_run_without_paths`，覆盖 App-created run manifest 使用 `provider.id = "app-native-cli"`，避免把当前执行形态误标为已接入 sidecar。
- `npx vitest run src/ai/ai-tauri-credential-persistence.test.ts src/ai/ai-credential-store.test.ts`，覆盖本机凭据持久化会保留 Hatch 专用 credential refs，同时继续过滤未知 refs。
- `npx vitest run src/hatch/hatch-generation-task.test.ts src/hatch/hatch-tauri-task-runner.test.ts`，覆盖 renderer runner 对 native status / execute / cleanup adapter 的命令参数、解析失败和 native 失败收敛。
- `npx vitest run src/suite/pet-suite-package-manifest.test.ts src/suite/pet-suite-package-bundle.test.ts src/suite/pet-suite-package-archive.test.ts`，覆盖主应用 `.zpet` manifest / bundle / archive 契约。
- `npx vitest run src/console/suite-panel.test.ts src/console/suite-package-actions.test.ts src/styles-console.test.ts`，覆盖控制台套组面板 Hatch 安装入口、重复提交保护、结果反馈、跨入口 pending guard 和紧凑宽度样式契约（历史验证范围；当前逐阶段状态验收见 ZP-2026-0153）。
- Browser 预览验证 `http://127.0.0.1:4175/?view=console&section=suite` 在 480px 宽度下没有水平溢出，Hatch 安装按钮可见并在套组 hero 内换行。

## Non-goals

当前边界不包含：

- 长期驻留 sidecar 服务、端口协议、远程任务队列或 renderer 直接消费工具链 run folder；
- provider 原始事件流；
- runtime 直接调用生图 API；
- 动画 spritesheet / atlas；
- 多帧动作系统；
- 云端市场或社区分发；
- 完全无人审阅的自动发布流程。
