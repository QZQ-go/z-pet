# Open Package Directory and Zip Import Roadmap

> 类型：development task plan
> 创建日期：2026-06-11
> 状态：completed（2026-06-11 已归档）
> 相关长期文档：`docs/product/开放桌宠包格式.md`、`docs/product/桌宠套组产品说明.md`、`docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
> 相关迁移文档：`docs/tasks/doing/ZP-2026-0005-open-zpet-format-v1-migration-roadmap.md`

## 背景

v1 开放包格式已经把格式事实收敛为一套目录结构：

```text
my-pet/
  manifest.json
  assets/
    idle.webp
    rest-phone.webp
  thumbnails/
    preview.webp
```

当前主应用已经支持 `.zpet` 文件导入导出。`.zpet` 本质上是上面目录结构的 zip 包形态，适合普通用户分享、下载和未来做系统文件关联。

但从开放生态和创作者心智看，只把 `.zpet` 作为唯一入口会让格式显得像 App 私有文件。创作者、运维脚本、Agent skill、Hatch 工具链、示例包和 Git 协作更自然的工作对象是目录；社区分发和通用工具也更容易理解 `.zip`。因此下一步应把 `.zpet` 从“唯一可导入入口”降级为“Z-Pet branded zip extension”，同时支持目录和标准 `.zip`。

## 核心判断

开放包格式的事实本体是：

```text
manifest.json + assets/ + thumbnails/
```

`.zpet`、`.zip` 和本地目录只是同一套 open package shape 的不同载体：

- `my-pet/`：authoring directory，面向创作者、脚本、Agent 和示例包。
- `my-pet.zip`：标准 zip 分发形态，面向开放生态和通用工具。
- `my-pet.zpet`：Z-Pet branded zip，面向普通用户分享、应用导出默认值和未来文件关联。

主应用导入不应把后缀当成格式事实。后缀只影响文件选择器默认过滤和用户心智；真正的格式判断应来自 manifest、目录结构和 package validation。

## 目标

1. 主应用支持从 v1 authoring directory 直接导入桌宠。
2. 主应用支持导入标准 `.zip` 包。
3. 继续支持 `.zpet` 包，并保持主应用导出默认后缀为 `.zpet`。
4. 三种输入必须复用同一套 manifest / asset / preview / ref 校验语义。
5. 导入成功后仍创建新的本地 suite，不改变当前 active suite。
6. 导入失败仍不追加 suite、不切换 active suite、不留下半安装资源。
7. Runtime、Pet Image Manager、Scheduler 和 Orchestrator 仍不直接读取外部目录或 zip entry。
8. 文档将 `.zpet` 明确为 branded zip extension，而不是开放格式本体。

## 非目标

- 不删除 `.zpet` 支持。
- 不把普通用户导出默认后缀改成 `.zip`。
- 不允许任意目录被 runtime 直接消费。
- 不放宽图片白名单；仍只支持 PNG / WebP。
- 不允许额外 zip entry 或目录中的额外文件被静默忽略。
- 不在主应用内执行第三方脚本。
- 不在本路线实现完整素材生产 IDE、在线市场或插件运行时。

## 产品语义

控制台导入入口应表达为“导入桌宠包”，而不是“导入 `.zpet`”。

推荐交互：

- 主按钮：`导入桌宠包`
- 菜单项：
  - `选择文件...`：接受 `.zpet` 和 `.zip`
  - `选择目录...`：接受包含 `manifest.json` 的 v1 authoring directory

导出仍默认生成 `.zpet`，文案可表达为“导出分享包”。后续如果需要，也可以在高级导出里增加“导出为目录”或“导出为 .zip”，但不作为本路线首要目标。

普通用户不需要理解三种载体差异。高级用户和文档中应明确：

```text
.zpet = Z-Pet branded zip
.zip = standard zip
directory = editable source shape
```

## 架构边界

当前 `src/suite/pet-suite-package-archive.ts` 已把 zip bytes 解析为 `PetSuitePackageBundle`。本路线应把“从载体读取 package entries”和“校验 bundle / 安装 assets”拆开：

```text
File path / directory path
  -> native read command
  -> package source entries
  -> source entry root normalization
  -> manifest parser + asset payload validation
  -> PetSuitePackageBundle
  -> import service
  -> installed asset store + local suite
```

建议抽象：

```ts
type PetSuitePackageSourceKind = "zpet" | "zip" | "directory";

interface PetSuitePackageSourceEntry {
  path: string;
  bytes: Uint8Array;
}

interface PetSuitePackageSource {
  kind: PetSuitePackageSourceKind;
  entries: Record<string, Uint8Array>;
}
```

zip 输入和目录输入都应最终进入同一个 `createPetSuitePackageBundleFromEntries()`。不要让目录导入拥有第二套 manifest sanitizer、asset ref 规则或安装流程。

导入安装边界也应从 archive bytes 中解耦：新增或抽出 `importPetSuitePackageBundleWithResult(bundle, ...)` 之类的 bundle-level import service，现有 `.zpet` archive 导入只作为 `parse archive -> bundle -> import bundle` 的薄封装保留。这样目录导入不需要先临时 zip 一次，也不会拥有第二套安装 / 回滚 / gallery membership 流程。

entry root normalization 负责把不同载体整理成同一套 package facts：

- authoring directory 选择的目录本身就是 package root，规范化后必须包含 `manifest.json`。
- zip / `.zpet` 可以是根级 `manifest.json`，也可以包含一个单一顶层目录包装，例如 `my-pet/manifest.json`；后者应在解析后剥离这一层目录前缀。
- zip / `.zpet` 如果同时存在多个顶层目录、顶层额外文件，或 wrapper 目录外还有 entry，应拒绝。

## 安全与校验规则

三种输入共享同一套 package validation 规则。下列规则在 entry root normalization 后判断：

- 规范化 package root 下必须存在 `manifest.json`。
- 只允许 package root 下的 `manifest.json`、`assets/` 下 manifest 声明过的 PNG/WebP，以及可选 `thumbnails/preview.webp`。
- zip 或目录中出现任何额外 entry 必须拒绝。
- 路径必须使用 `/` 分隔，拒绝绝对路径、`../`、`.` 空段、反斜杠、NUL、协议 URL、超长路径和隐藏逃逸路径。
- 资产必须校验 path、mime、扩展名、size、实际 bytes 长度、文件头和图片尺寸。
- `package` ref 只能引用 manifest `assets`；`system` ref 必须存在于 built-in registry；portable `user` ref 必须拒绝。
- 大小上限沿用 v1：manifest 256 KiB、单图 8 MiB、资产总大小 64 MiB、输入 archive bytes 80 MiB、解包后 entry 总 bytes 80 MiB、asset 数量 128、图片最大 4096 x 4096。

这些校验仍按现有职责分层：

- native file / directory command 负责文件系统安全、symlink / hardlink / 特殊文件拒绝、路径逃逸拒绝、粗粒度目录白名单和输入大小上限。
- source entry builder 负责 root normalization、entry 白名单、manifest 文件大小、额外 entry、manifest 声明与 payload 对齐。
- manifest sanitizer 负责 schema、portable ref、built-in system asset registry、敏感文本和本机私有路径拒绝。
- bundle validator 负责 asset payload、图片文件头、图片尺寸、byte length、asset 总量和总大小。

目录输入还应额外注意：

- 只递归读取允许目录：根、`assets/`、`thumbnails/`。
- 拒绝 symlink、hardlink、特殊文件、隐藏逃逸和目录 entry 冒充文件。
- 不跟随 symlink。
- 读取目录时应先枚举和做 native 层安全校验，再读取文件内容；manifest 声明和额外 entry 的最终拒绝在 source entry builder 中完成，避免 Rust 侧复制 TypeScript manifest 语义。

`.zip` / `.zpet` 输入还应额外注意：

- 两者都按 zip archive 解析。
- `.zip` 不应因为后缀普通而放宽任何 entry 规则。
- `.zpet` 与 `.zip` 的 manifest schema 完全一致。
- 支持 zip 工具常见的单一顶层目录包装；包装层只作为载体噪音被剥离，不进入 package path 事实。

## 实现波次

### Wave 0：开发文档与长期文档对齐

状态：已完成。

目标：

- 新增本文。
- 更新 `docs/development/README.md` Active 列表。
- 实现前，将产品文档和架构文档中“`.zpet` 是开放格式本体”的核心定位调整为“开放包格式本体是目录结构；`.zpet` 是 branded zip extension”。README、示例和细节 polish 可留到 Wave 4。

验收：

- 文档明确三种载体：directory、`.zip`、`.zpet`。
- 文档明确 `.zip` / `.zpet` 既支持根级 package，也支持单一顶层目录包装。
- 文档明确主应用导出默认 `.zpet` 不变。
- 文档明确三种输入必须复用同一套 validation 和 import service。
- 产品和架构长期文档的核心定位不再把 `.zpet` 表达为格式本体。

### Wave 1：Package Source Entry 抽象

状态：已完成。

目标：

- 从 `src/suite/pet-suite-package-archive.ts` 抽出 entry-level bundle builder。
- 新增 `createPetSuitePackageBundleFromEntries(entries)`，由 zip parser 和未来目录 parser 共用。
- 新增 bundle-level import service，例如 `importPetSuitePackageBundleWithResult(bundle, ...)`，现有 archive import 改为薄封装。
- 保持现有 `.zpet` archive parser 行为不变。
- 补测试证明 `.zpet` archive parser 仍拒绝额外 entry、缺失 asset、size mismatch、文件头不匹配和 package ref 缺失。

验收：

- `npx vitest run src/suite/pet-suite-package-archive.test.ts src/suite/pet-suite-package-import.test.ts`
- 重构后 `.zpet` 导入测试无行为变化。

### Wave 2：`.zip` 文件导入

状态：已完成。

目标：

- Tauri suite package read command 接受 `.zip` 和 `.zpet` 文件。
- 前端文件选择器允许 `.zip,.zpet`。
- UI 文案从“导入 `.zpet`”收敛为“导入桌宠包”。
- `.zip` 输入复用 zip archive parser，不新增 schema。
- zip parser 支持单一顶层目录包装，并在进入 bundle builder 前剥离 wrapper prefix。

验收：

- `.zip` 包含合法 v1 目录结构时可以导入，包含 `my-pet/manifest.json` 这种单一顶层目录包装时也可以导入。
- `.zip` 缺少 manifest、包含额外 entry、路径逃逸或 asset ref 缺失时失败且不改变 active suite。
- `.zip` 同时包含多个顶层目录、wrapper 外额外 entry 或根级 package 与 wrapper package 混用时失败。
- `.zpet` 既有导入仍通过。
- 相关 UI 测试更新为“package file”而不是只写 `.zpet`。

### Wave 3：目录导入 Native Command

状态：已完成。

目标：

- 新增 native read command，接收目录路径并返回允许 entry 的 bytes。
- 目录枚举必须拒绝 symlink、hardlink、特殊文件和路径逃逸；manifest 声明外额外文件由 shared source entry builder 拒绝。
- 前端新增 `select directory` 导入入口。
- 目录输入通过 `createPetSuitePackageBundleFromEntries()` 进入同一 import service。

验收：

- 合法 authoring directory 可以导入并创建新 suite。
- 目录中出现未声明图片、隐藏文件、额外 README、symlink、空目录或 `../` 逃逸时失败。
- 导入失败不追加 suite、不切换 active suite、不留下可见 gallery membership。
- `npm test` 或聚焦 suite package / Tauri command 测试通过。

### Wave 4：审阅体验与文档回填

状态：已完成。

目标：

- 普通导入 review 显示来源类型：目录、`.zip`、`.zpet`。
- Review 展示 metadata name / author / version、suite name、素材数量、图库项数量和 preview 状态。
- 更新 v1 migration roadmap、README 示例，并补齐产品 / 架构文档在 Wave 0 后剩余的细节 polish。
- 如需示例包，在 `examples/zpet-packages/<name>/` 提供目录形态，并说明可 zip 或改后缀为 `.zpet`。

验收：

- 用户能从 UI 理解导入的是同一种桌宠包，只是来源载体不同。
- 长期文档、README 和示例不再把 `.zpet` 表达为唯一开放格式入口。
- 示例目录能被目录导入、zip 导入和 `.zpet` 导入三条路径接受。

落地记录（2026-06-11）：

- 普通文件导入、目录导入和 Hatch 安装都先进入同一张 package review 确认卡片，再创建新的本地 suite。
- Review 显示 suite name、package metadata name / author / version、来源类型、素材数量、图库项数量和 preview 状态；无 preview 时显式展示“无预览图”。
- 数据层通过 `sourceKind: "directory" | "zip" | "zpet"` 把载体类型写入 open review summary 和 import summary；直接导入 API 保持原有薄封装语义，不被迫先走 UI review。
- README、产品索引和 v1 migration roadmap 已回填 `.zpet` 是 branded zip extension、目录 / `.zip` / `.zpet` 共享同一校验与导入服务的事实。
- 示例包目录仍未新增；当前仓库没有稳定可提交的示例素材源，这一点留给后续公开说明 / 示例包任务单独推进。

## 测试计划

建议新增或扩展测试：

- `src/suite/pet-suite-package-source.test.ts`
  - entries builder 接受合法目录结构。
  - entries builder 拒绝额外 entry、缺失 manifest、路径逃逸、声明和 payload 不一致。
  - root normalization 接受 zip / `.zpet` 的单一顶层目录包装，并拒绝多个顶层目录或 wrapper 外 entry。
- `src/suite/pet-suite-package-archive.test.ts`
  - `.zip` 和 `.zpet` bytes 共用 parser 行为。
  - archive parser 接受根级 package 与单一顶层目录包装两种 zip 形态。
- `src/suite/pet-suite-package-import.test.ts`
  - directory / zip / zpet 最终都创建同一种 imported suite。
- `src-tauri/src/commands/suite_package.rs` 或新 command 测试
  - 文件扩展名接受 `.zip` / `.zpet`。
  - 目录 command 拒绝 symlink、hardlink、特殊文件和路径逃逸。
- `src/console/suite-package-actions.test.ts`
  - 文件导入文案和 accept filter。
  - 目录导入入口调用目录 command。

## 迁移与兼容

- 已存在 `.zpet` 包继续可导入。
- 主应用导出默认仍为 `.zpet`，避免破坏已有用户心智和未来文件关联。
- 运维脚本 `ops/convert-legacy-zpet.mjs` 继续输出 `.v1.zpet`；另有 `ops/zpet-to-directory.mjs` 可把开放 `.zpet` / `.zip` 或旧 `z-pet-suite` v1 包转换为 authoring directory，用于存量包目录化查看与后续素材运维。
- 旧 `format: "z-pet-suite"` 包仍不作为主应用长期兼容目标；继续通过转换脚本或完整 CLI 迁移。

## 开放问题

- 是否允许目录中存在 `README.md`、`LICENSE` 等创作者辅助文件？当前建议先拒绝，保持和 zip entry 白名单一致；如果后续要允许，应明确它们不进入 package facts，也不影响导入。
- 导出是否需要支持“导出为目录”？当前建议后置，先解决导入；目录导出更适合完整 CLI 或 Hatch 工具链承接。
- `.zip` 文件选择器是否默认显示，还是放进“所有支持的包”？建议默认显示 `.zpet,.zip`，让开放性直接可见。
