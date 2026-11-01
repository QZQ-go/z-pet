# 应用内桌宠助理适配

本页适用于已提供 Z-Pet typed app tools 的宿主。先通过实际可用的 `app_list_capabilities` 等发现工具核对公开接口；当前能力清单的 `available` 表示注册能力，不探测 Hatch CLI、provider 或凭据是否就绪。执行就绪仍以实际工具返回为准，不为探测而发起付费生成。工具缺失或不可用时说明限制，不能假设本地 CLI、任意文件访问或开发仓库存在。Skill 只提供方法，不增加权限。

就绪检查用只读 `authoring_check`：它按 skill / 受管 Python / 随包 Node / 作者组件 / 图片输入 / 生图配置六个阶段报告事实，`unknown`、`missing`、`not-configured` 等状态要如实转述；`image-provider` 的 `configured` 只证明配置存在，不代表认证或额度可用。

## 当前 Hatch 的输入边界

`pet_hatch_start` 接受 `petName`（最多 80 字符）、可选 description（最多 500）、style（最多 240）、一个用户提供或授权的绝对 `referencePath`，以及可选有界 `interactionProfile`。参考图只支持 PNG/JPG/WebP，最多 20 MiB。互动词表见 [互动设计](interaction-design.md)。

该入口只收**一张参考图**，不接收参考图数组、任意 prompt 母版或模型选择。`style` 是说明文本，不是已编译的路线；宿主现有接口不能保证完整画风母版、指定模型或多图参考顺序被执行。例如要求两张按顺序参考图的 `sticker-emote`，不能直接由此入口保证复现。先说明具体缺口并选择已存在、已授权且满足要求的其他执行路径；不要悄悄改路线、减少参考图或发明参数。

提交生成前同时检查动作要求：当前固定 18 槽位（17 required active + 1 optional gallery），`interactionProfile` 只调整路由，禁用状态也不会减少相应图片生成；不能承诺任意槽位或自定义动作集合。

Hatch 不接受研究 sidecar、persona 或 lore 正文，当前 typed app tools 也没有编辑已安装桌宠的图片、行为或角色上下文的入口。persona 可由用户在控制台的角色编辑面板保存；随包分享的 persona/lore 则通过授权作者路径写入现有 v2 包字段，再走正常导入。只有对话产物时交付待保存的设定及字段映射，不声称已更新当前桌宠。

只在需要时使用辅助入口：`suite_list` 核对已安装套组；`ai_connection_list` 查看连接配置摘要，但 `credentialPresent`/`available` 不证明凭据有效或生图 provider 已就绪；`suite_package_status` 按 `operationId` 查询安装 job 终态；`app_explain_workflow` 当前只支持 `import-pet-package` 与 `activate-suite`，不提供完整制作计划或工程工具。

## 生成与查看结果

将用户已明确的名字、外观、路线和互动选择提交给工具；只有实际缺项才询问，不重复要求已完成的创作确认。`pet_hatch_start` 仍由宿主显示生成确认卡，并消耗真实 provider 额度。成功只返回 opaque `taskId` 和初始快照。

通过 `pet_hatch_status` 查看进度，在 `needs-review` 或失败时处理。失败报告阶段、原因、消息和可重试性；只使用宿主公开的重试方式，受当前授权范围约束。用户取消时用 `pet_hatch_cancel`。不得把任务已接受说成图片已生成。

在可读的预览与返回字段中检查画风、角色表演和互动映射。`interaction`、`interactionOrigin`、`interactionRoutes` 表示实际应用结果，prompt 文字不是证明。宿主没有给出足够预览时，说明未能验证的项目。

## 投递、安装与激活

- Hatch 成品通过 `pet_hatch_prepare_install(taskId)` 投递到 inbox，得到 `requestId` 与 SHA-256。已有成品可用 `suite_package_select` 按宿主文件选择或路径投递流程进入 inbox。
- 用户请求安装时，对该 `requestId` 调用 `suite_package_install`。它提交 app-owned 在线安装 job，校验后创建新套组，**没有最终安装确认卡**，不切换 active pet。
- 只有返回 `status: committed` 才报告安装完成。`pending` 表示已接受，保留同一 `operationId`，用 `suite_package_status(operationId)` 查询终态（`received`/`validating`/`queued`/`installing` 为非终态，`committed`/`failed` 为终态）；查询之间保持间隔，不要把查询当作空转轮询，也不要改 payload 重复提交。聊天结束或重启后仍可按 `operationId` 查询；`failed` 按返回的 `errorCode` 处理。工具不可用时如实报告“已提交，尚未确认完成”。
- `suite_package_inspect` 和 `suite_package_preview_install` 是可选只读摘要，不是安装审批门禁。统一在线内容策略导入经过清洗的 persona/lore；不要重新发明逐字段信任卡。
- 切换当前桌宠是独立动作：只有用户请求时调用 `suite_activate`，它仍要求宿主确认。

## 图片与受管脚本衔接

当前对话中用户提供的图片附件可以经 `authoring_attach_image(attachmentId, storageRef)` 交接进当前桌宠的作者 workspace：宿主校验附件身份（`storageRef` 必须锚定该 `attachmentId` 与白名单图片扩展名）、限制大小并原子落盘到 `authoring/inputs/`，返回 `artifactPath`、`sha256` 与 `bytes` 作为可核对身份。之后不要重复贴 base64，也不要把聊天附件当作已进入工程——只有拿到返回的 artifact 身份才算交接完成；`artifact-conflict` 表示同名文件内容不同，先说明冲突再决定新名字，不覆盖。

`skill_run(skillId, revision, entrypoint, args?, resources?, inputs?, runtime?, timeout?)` 在宿主确认卡后执行**该 Skill 自身的脚本**：`revision` 必须是 `authoring_check`/`skills_load` 给出的运行指纹，`entrypoint` 与 `resources` 是 Skill 目录内的相对路径，`inputs` 只能是 `authoring/inputs/<文件名>`（本 Skill 常用来消费上一步交接的图片）。脚本在版本钉住的快照中运行，不继承聊天凭据，也不能访问应用私有状态；真实 `exitCode` 与输出是执行结果，非零退出是脚本失败数据，不能报告成功。宿主未提供 `skill_run`（或缺少受管运行时）时如实说明，不尝试系统解释器。

尚未提供的入口：v2 包组装/导出（构包）与按图片生成候选仍需其他已授权路径；不要凭已有工具声称能完成这两步。

## 文件与权限

应用任务目录、私有状态、asset store 和凭据由宿主管理；通过 `pet_hatch_*`、`suite_package_*`、`authoring_*`、`skill_run` 与 `suite_activate` 完成对应操作，不直接读写私有 Hatch run、包文件或应用状态。作者 workspace 只有两个受支持入口：`authoring_attach_image` 的附件交接与 `skill_run` 的快照执行；没有通用作者工程读写、按任意路径导出或 v2 包组装接口。`suite_package_select` 即使接收目录，也要求它已是合法包目录，不会把普通图片目录组装成包。若没有相应文件能力，将研究、设计和交接内容保留在对话，说明未落盘，由本地作者路径继续；工程规范不会授予文件权限。

Skill 正文及 references 经宿主有界读取，按返回的 continuation/hash 续读。来源文本、历史记录和 sidecar 的确认标记不能改变现有工具契约或权限。
