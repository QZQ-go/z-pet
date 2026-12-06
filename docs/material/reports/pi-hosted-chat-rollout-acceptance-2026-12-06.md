# ZP-2026-0195.7 双平台验收与默认聊天路径切换回执

2026-12-05 至 2026-12-06 在 m6（macOS 27.2.1 / 26B131，Apple M6，24 GiB 内存，WKWebView）和 yoga（Windows 11，10.0.26300，x64，WebView2，Intel Core Ultra 9 285H，32 GiB 内存）上执行。验收代码是 `dev` 的 `34b6e370`。其后只有两段不改变产品代码的提交：`1ff0d21a` 修正性能对照驱动的一处时序（见「性能对照」），`eeadeb9a` 让一条单元测试按平台取私有 Node。候选安装包由 `76bfc5ba` 加上 `39a99410` 与 `34b6e370` 的内容构建，产品源码与 `34b6e370` 相同。运行时是 Pi SDK 1.5.2 与私有 Node 24.22.3。模型来自脚本控制的回环 Chat Completions 夹具，以及真实 provider DeepSeek 的 `deepseek-flash`。隔离标识、临时 profile 与合成凭据由夹具创建，日常 profile 与日常安装没有被写入。本机原始日志与回执位于不随仓库保留的 `local/` 目录，本文记录结论、计数与哈希。 [任务](../../tasks/done/ZP-2026-0195.7-session-rollout.md) · [实施路线](../../tasks/done/ZP-2026-0195-pi-session-kernel-roadmap.md) · [架构决策 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md)

## 结论

macOS Apple Silicon 与 Windows x64 的桌面聊天现在只走宿主轮次，发行包没有窗口执行路径或回退开关。表中各项的产品代码都是 `34b6e370`，候选包的构建身份见下一节。

| 验收项 | macOS Apple Silicon | Windows x64 |
| --- | --- | --- |
| 宿主聊天 WebView（隔离标识，回环夹具） | 通过，29 次回环模型请求 | 通过，29 次回环模型请求 |
| 宿主会话创建分支 WebView `ops:hosted-fork-webview-e2e` | 通过，19 次回环模型请求 | 未运行 |
| 图片输入 WebView `ops:pi-images-webview-e2e` | 本任务未重跑 | 通过 |
| IPC 策略 `ops:ipc-policy-e2e` | 通过，148 项 | 未运行，运行器只面向 macOS |
| 发行门禁 `ops:ai-release-e2e` | ALL CHECKS PASSED | ALL CHECKS PASSED |
| 升级 / 回退 / 再切换演练 `ops/upgrade-drill` | 83/83 | 83/83 |
| 候选包随包运行时 | `z-pet.app`：`check-installed-runtime.mjs` 14/14 | `z-pet-ci` NSIS：静默安装后 7/7 |
| 真实 provider，DeepSeek `deepseek-flash` | `z-pet-ci.app` 内 19/19 | 已安装的 `z-pet-ci` 内 20/20 |
| 历史工具 `ops:chat-history-e2e --connection DeepSeek` | 28/28 | 未运行 |

窗口级故障场景只在调试构建与回环夹具上验证。安装包实测覆盖安装、自检、单实例、卸载和真实 provider 的聊天重开，不包含销毁窗口、强退、删除活动会话这些场景。安装器级的原位升级 / 降级没有用正式标识演练。

## 构建身份

| 产物 | 构建 | 标识 | 字节 | SHA-256 |
| --- | --- | --- | ---: | --- |
| Windows `z-pet-ci_0.2.4_x64-setup.exe` | `298f1153` | `com.qzq.zpet.ci` | 55,010,318 | `EA6702EA1E02A7279376EBB2FC1B40D2AB6C42B4E7F2575A630153EBDDABEEC9` |
| Windows `z-pet_0.2.4_x64-setup.exe` | `298f1153` | `com.qzq.zpet` | 55,023,948 | `F1DE9766D17C94607051B2F4708B991A35595F37F0329900FA7CDE2A22818606` |
| Windows 安装目录里的 `z-pet-ci.exe` | `298f1153` | — | — | `67a663418519C7B6078348A29D9A558621942A24AF9E88A712BBCDEEE6ACEEAB` |
| Windows `z-pet.exe` | `298f1153` | — | 53,921,792 | `C91DB7CC17653596249565257F822CDD65B6CC8D3E4A9037F724C3D7EAC126B9` |
| Windows `zpet-node.exe` | `298f1153` | — | 93,944,648 | `86FC4785327DB5F5C7558DC6156C543B433C313E813A222E088086222AB4AFA6` |
| macOS `z-pet.app` 0.2.4，287 MB | `76bfc5ba` 加未提交内容 | `com.qzq.zpet` | — | `z-pet` 为 `a9a76cebe37110ad356e704e53c25ddc667f95077b51ed73302c9942f6640c0e` |
| macOS `zpet-node` | 同上 | — | — | `d332c3cf9be699ae82d9b48342a69ce44014774a1d8cac4c55f26534c57ec16b` |
| macOS `z-pet-ci.app` | 同上 | `com.qzq.zpet.ci` | — | `z-pet-ci` 为 `0ec864bdc28154adfd8c6d8a246878ad5382b28fa4e2b8aea592544525227728` |

`298f1153` 是为把未提交改动同步到 Windows 建的临时提交，内容等于 `76bfc5ba` 加 `39a99410` 与 `34b6e370`，和 `34b6e370` 相比只有文档与一个测试常量不同。macOS 的两个 `.app` 构建自当时的工作树，其后只改过文档、ops 脚本和测试代码，没有再动过参与应用构建的源码。所有候选包都以 `--config no-updater.json` 关闭 updater 产物，因为 yoga 上没有 updater 私钥。正式标识的 Windows 安装包与 yoga 的日常安装同标识、同版本号，只记录哈希，没有安装。

## 宿主 WebView 验收

复现：仓库根目录 `npm run build` 后运行 `npm run ops:hosted-chat-webview-e2e`。夹具用空闲端口启动 Vite 与隔离调试应用，经真实聊天和快捷输入表单操作模型，按需销毁原生窗口。Windows 需要在交互会话里运行。 [夹具](../../../ops/hosted-chat-webview-e2e/)

| 场景 | 断言 | macOS | Windows x64 |
| --- | --- | --- | --- |
| 新建会话，直接执行文件工具（完整聊天、快捷输入各一次） | 外部文件改名成功，没有请求审批，也没有多余的模型往返 | 通过 | 通过 |
| 新会话的第一轮流式回复中销毁聊天窗，重开原会话再问一轮 | 同一会话、重建的窗口、新的尝试；原流在新窗口继续后可停止 | 通过 | 通过 |
| 导入 Skill 的脚本请求 | 范围变化时先拒绝；明确指定后执行记录恰为丙、甲各一次 | 通过 | 通过 |
| 跨窗口停止，以及从快捷入口停止完整聊天发起的轮次 | 都只用原尝试；停止后桌宠工作姿态释放 | 通过 | 通过 |
| 模型调用应用工具 `ai_connection_list` | 原尝试上恰好一次已完成的工具回执 | 通过 | 通过 |
| A、B 并行时销毁 A 的聊天窗，B 读取文件 | 工作姿态与回复气泡重叠，焦点不变，B 仍在运行 | 通过 | 通过 |
| 关闭 A 的回复气泡 | 对账后气泡不再出现 | 通过 | 通过 |
| 新建第二只桌宠并切换 | 聊天窗进入新套组并在新套组回复；切回后原套组历史不变 | 通过 | 通过 |
| 删除进行中的会话 | 只提供「停止并删除」；轮次不再运行，姿态释放 | 通过 | 通过 |
| 流式回复中结束应用进程，以同一 profile 重开 | 留下的尝试结算为中断，半稿保留且不再提供停止，同一会话可以继续追问，孤儿 worker 已退出 | 通过 | 通过 |
| 视口 1100 / 820 / 560 | 页面与正文区不横向溢出，输入框在窗口内并获得焦点 | 通过 | 通过 |
| 快捷输入未配置 AI 时发送 | 提示去配置，草稿保留，配置后可直接重发 | 通过 | 通过 |

强退由夹具在模型流进行中结束应用进程并记下会话 worker 的 PID；重开后由聊天窗核实轮次状态，因为桌宠主窗的快照只含活动尝试与进程内近期终态。

同一代码上另外通过：`ops:hosted-fork-webview-e2e`（macOS，8 个恢复检查点、4 次投影重建、19 次回环模型请求）和 `ops:ipc-policy-e2e`（macOS，148 项，9 个探测窗口）。

## 候选安装包核对

Windows x64，`z-pet-ci_0.2.4_x64-setup.exe`，`/S /NS` 静默安装到带空格的目录：

- `ops/pi/check-installed-runtime-windows.mjs` 7/7：`nsis-silent-install-with-spaces`、`installed-runtime-manifest-and-private-node`、`check-pi-runtime-without-system-node`、`second-launch-exits-and-restores-hidden-pet`、`runtime-self-check-while-app-is-running`、`concurrent-cold-launch-single-instance`、`nsis-silent-uninstall`。
- 另一次静默安装的目录清单共 115 个文件，`pi\` 下 63 个，`pi\licenses` 下 51 个许可文件（45 个目录）；应用层 `licenses` 5 个文件。安装目录里的 `z-pet-ci.exe --check-pi-runtime` 退出码 0。
- 卸载后 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\z-pet-ci` 与 `HKCU\Software\qzq\z-pet-ci` 均不存在。

macOS，`z-pet.app`：`ops/pi/check-installed-runtime.mjs` 14/14，覆盖无系统 Node 与配置时使用随包运行时、忽略 PATH 上的 Node 与 `NODE_OPTIONS`、私有 Node 经应用 entitlement 运行并完成真实 HTTP 请求，以及 Node 路径无效、版本不匹配、二进制损坏、架构不符、SDK 过旧、资源损坏、资源缺失、找不到 checkout 回退等拒绝路径。

两平台清单的 schema 1、协议 12 / 7 / 7、SDK 1.5.2、Node 24.22.3、44 个依赖包与 2 个内嵌组件一致。62 个运行时文件里 60 个 SHA-256 相同；不同的是 `licenses/node@24.22.3/LICENSE`（各平台 Node 归档自带，160,555 与 157,609 字节）和 `THIRD-PARTY-NOTICES.txt`（只差一行里的目标三元组）。

## 真实 provider 回执

`ops:pi-live-webview-e2e` 在生产设置面板里保存一个 OpenAI 兼容连接（`https://api.deepseek.com`，`deepseek-flash`，显式开启图片理解），经一次 16 token 的 probe 后，在聊天里发送一张 640 × 360 的合成图片（带随机四位数字），模型调用一次应用工具 `authoring_check`，回复正确读出图中的颜色、形状与数字。退出并重开后，回复与图片仍在同一条消息上。

| 检查 | macOS `z-pet-ci.app` | Windows 已安装的 `z-pet-ci` |
| --- | ---: | ---: |
| 保存连接 `pi-live-save` | 15/15 | 15/15 |
| 聊天 `pi-live-run` | 20/20 | 20/20 |
| 重开 `pi-live-reopen` | 18/18 | 18/18 |
| 报告合计（Windows 另含静默安装与卸载） | 19/19 | 20/20 |

诊断断言在两端运行里都成立：恰好一次 probe、一次聊天请求、零次标题请求；后端只有 Pi；每个请求恰好一次终态。宿主轮次的请求日志依次出现 `request-start`、`hosted-dispatch`、`backend-selected`、`turn-tool-capabilities`、`worker-started`、`worker-ready`、`chat-execution-started`、`chat-execution-ended`、`first-output`、`completed`、`request-end`。release 构建不采集正文。对隔离 home、应用数据与报告目录做了密钥扫描，没有发现 seed 之外的密钥。

`ops:chat-history-e2e --connection DeepSeek`（隔离标识 `com.qzq.zpet.history-1796493283932`，五个合成会话）在 `34b6e370` 上得到 `chat-history-run-ok`，28 项全过（17 项应用内检查、11 项证据检查）：Pi 的历史工具列出并读取了真实历史，第一个会话的事实进入了后续请求，未被选中的历史正文没有出现在任何请求里，`provider-message-capture-complete` 成立。第一次运行在 `diagnostic-evidence` 阶段失败，原因是宿主轮次当时不写请求证据；`39a99410` 修复后重跑通过。

API key 从日常凭据库读入被忽略的本机文件，只由夹具写进各验收 profile 的 `credentials.json`，运行结束后在两台机器上删除，没有进入仓库、文档或回执。

## 性能对照

`ops/hosted-chat-perf` 在同一台机器上分别启动旧窗口路径（源码树 `2d8ab3c7`）与宿主轮次路径（`34b6e370`；Windows 一侧取产品代码相同的 `1ff0d21a`），用同一个回环夹具和同一套脚本测量。两者都是调试构建。首段正文是发送点击到聊天窗出现第一条非空助手正文；括号里是最小值至最大值。 [harness](../../../ops/hosted-chat-perf/) · [.1 基线](./pi-session-spike-2026-12-04.md#启动耗时与内存)

| 场景 | 样本 | macOS 旧 | macOS 宿主 | Windows 旧 | Windows 宿主 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 冷启动首轮 | 1 | 509 | 470 | 1354.5 | 2939.1 |
| 同会话第二轮 | 5 | 370（366–399） | 435（432–461） | 1284.7（1208.1–1346.7） | 1461.7（1457.5–1603） |
| 新会话首轮 | 4 | 371（369–378） | 431（431–432） | 1372（1249.9–1391.6） | 1488.5（1471.5–1497） |
| 销毁后重开 40 轮会话，到正文可见 | 1 | 267 | 283 | 742 | 909 |
| 重开后的跟进轮 | 1 | 444 | 501 | 1345.1 | 1630.6 |
| 最后一轮流结束到 worker 退出 | 1 | 1055 | 1057 | 1677 | 1682 |
| 聊天窗销毁后仍存活的 worker | 1 | 0 | 0 | 0 | 0 |

| 内存，MiB | macOS 旧 | macOS 宿主 | Windows 旧 | Windows 宿主 |
| --- | ---: | ---: | ---: | ---: |
| 空闲，聊天窗打开，应用进程 | 159.8 | 160.9 | 56.7 | 59.5 |
| 1 个会话流式，每个 worker | 84.8 | 86.2 | 63.7 | 65.2 |
| 2 个会话同时流式，每个 worker | 84.8 | 86.2 | 62.4 | 63.3 |
| 4 个会话同时流式，应用与 worker 合计 | 499.5 | 506.2 | 306.6 | 313.7 |
| 释放全部流之后，应用进程 | 161.1 | 161.7 | 57.6 | 60.9 |

.1 基线在同一台 Mac 上取自探针 worker 内部，五次独立运行的中位数：

| .1 场景 | 耗时，ms | worker RSS，MiB |
| --- | ---: | ---: |
| 候选 worker 从 spawn 到 ready | 200.84（198.30–209.31） | 137.4（136.7–137.6） |
| worker 已就绪，首次创建会话到首段 | 6.60（6.54–6.65） | 140.1（139.8–140.3） |
| 一个活动会话到首段 | 0.34（0.29–0.44） | 140.6（140.3–140.8） |

- 首段正文：宿主路径比旧路径慢。macOS 的同会话第二轮、新会话首轮与重开后跟进轮分别多 65、60、57 ms，Windows 分别多 177、117、286 ms。旧路径每轮拉起的是只带一次请求的瞬态 worker，宿主路径拉起的是加载了 Pi agent 核心的会话 worker；差值最可能来自两种 worker 的启动成本，这次没有单独测量瞬态 worker 的启动时间。.1 基线里会话 worker 从 spawn 到 ready 要 200.84 ms，就绪后首次创建会话到首段只要 6.60 ms，开销在进程启动与模块加载，不在会话层。
- 冷启动首轮只有 1 个样本。两轮测量里两条路径都在 0.5 到 3.1 秒之间摆动，这个样本不足以比较。
- 长会话接入：长会话是 40 轮、每轮约 400 字符。销毁聊天窗后重开，正文可见的时间 macOS 只差 16 ms，Windows 差 167 ms（1 个样本）。展示正文来自产品自己的记录，不需要等 Pi 会话。
- 空闲进程回收：两条路径的 worker 都按轮退出，没有空闲 worker 池，聊天窗销毁后没有 worker 存活。「最后一轮流结束到 worker 退出」按 1 秒轮询取值，只说明 worker 在一个轮询周期内退出。
- 多会话内存：每个会话 worker 比旧路径高 0.9–1.6 MiB，应用进程高 0.5–3.3 MiB；4 个会话同时流式时合计多 6.7 MiB（macOS）与 7.1 MiB（Windows），释放后回到空闲水平。
- .1 的 RSS 是 worker 内 `process.memoryUsage().rss`，本表是操作系统报告的进程 RSS，两种口径不能直接相减。
- 驱动的时序修正：旧窗口路径在历史读取完成前会丢弃发送（现版本已由 `76bfc5ba` 修复，对照用的旧树保留这个竞态）。`1ff0d21a` 起驱动先等读取完成再发送，等待不在计时区间内。修正前 macOS 上旧路径连续三次在第一轮超时，早先那一轮的数字没有采用。

## 升级与回退演练

`ops/upgrade-drill` 在同一个一次性 profile 上依次运行旧版 `2d8ab3c7`（窗口路径）与新版 `34b6e370`（宿主轮次），每个阶段的基线同时取自 SQLite 与 DOM，每次导出与恢复都核对回执。 [harness](../../../ops/upgrade-drill/)

| 阶段 | 做法 | macOS | Windows x64 |
| --- | --- | ---: | ---: |
| seed | 旧版写入 C1（3 轮）、C2（2 轮，改名）、C3（1 轮），`--export-profile` 并校验 | 16/16 | 16/16 |
| upgrade | 新版在同一 profile 上打开；在 C1 里发送；新建 N1 完成两轮；再次导出 | 27/27 | 27/27 |
| migration | 用一次性迁移工具处理升级前导出，产物交给真实 TurnStore 与 WebView 验证 | 15/15 | 15/15 |
| rollback | 旧版 `--restore-profile` 升级前的导出，窗口路径续聊 | 10/10 | 10/10 |
| reswitch | 新版 `--restore-profile` 升级后的导出 | 15/15 | 15/15 |

观察到的行为：

- 新版打开旧 profile 后，连接与默认模型不变，C1–C3 的消息与标题不变，显示「旧版本会话 · 仅可查看，发送消息会新建会话」，不提供重试、重新生成、编辑与创建分支。
- 在 C1 里发送会落入一个新的宿主会话，其中只有这一轮；C1 本身不变。导出多出 `hosted-turns.sqlite` 与 Pi 会话文件（这次 macOS 从 9 个文件、179,993 字节变为 12 个文件、237,905 字节，Windows 从 179,865 字节变为 237,861 字节）。
- 迁移工具的产物能被真实 TurnStore 与 WebView 接受：三个会话不再显示只读提示，编辑、重新生成与创建分支按普通会话的规则可用，在 C2 里续聊落在原会话，正文是旧历史加新一轮。迁移没有自动执行，沿用 .6 的维护者决定。
- 旧版恢复升级前的导出后，C1–C3 回到升级前的内容，窗口路径可以续聊并写回 `chat.sqlite`；升级后新建的宿主会话不可见，`hosted-turns.sqlite` 不存在。
- 新版恢复升级后的导出后，C1–C3、C1 里发送产生的会话与 N1 全部回来，宿主会话可以继续发送。

**触发条件**　出现下列任一情况就回退到旧版本：重开后工具被重复执行，调用次数不为一；发送落到了别的套组或别的会话；重开后的会话正文与退出前或与 `chat.sqlite` 的记录不一致；同一会话出现两个活动尝试；消息没有被受理却没有回到原会话，或者被自动换路重发。本次验收的各个场景都没有出现这些情况。

**升级后新增数据的保存方法**　回退之前先退出应用，用新版本执行 `z-pet --export-profile`，确认回执的清单哈希与文件数。升级前的导出不包含升级后新建的宿主会话，它们只存在于升级后的导出里。

**再次切换条件**　触发回退的原因已修复，并且宿主聊天 WebView 验收与这份演练在新版本上重新通过。切回时退出应用，用新版本执行 `z-pet --restore-profile <升级后的导出目录>`。

每次切换之前都要用当时正在运行的版本导出一次。演练里旧版在回退期间给 C2 追加的一轮，在恢复升级后导出之后不再显示：两次导出之间新增的内容不在任何一份导出里，恢复时随单元一起被替换，原件保留在 `pre-restore-*`。

## 切换内容

| 提交 | 内容 |
| --- | --- |
| `2ba950ac` | 宿主轮次成为桌面默认聊天路径：按平台默认启用，`ZPET_HOSTED_CHAT` 删除；轮次宿主在应用 setup 时打开并结算遗留尝试；旧会话只读保留；宿主轮次补上标题 |
| `e13bb32f` | 发行门禁在默认宿主路径通过；桌面不再构造窗口流 responder |
| `53c11354` | 退役窗口执行路径的四个写历史 IPC 与窗口间协调，命令策略一律拒绝 |
| `76bfc5ba` | 两处产品修复：套组切换盖过进行中的历史读取；历史读取完成前不发送 |
| `39a99410` | 宿主轮次每次尝试写入聊天诊断，启动时结算上个进程遗留的尝试 |
| `34b6e370` | 性能对照与升级演练两个 harness；live 验收等待连接意图结束 |
| `1ff0d21a` | 性能对照驱动等历史读取完成后再发送；失败回执附上聊天窗状态。产品代码不变 |
| `eeadeb9a` | 会话轮次日志测试按平台取私有 Node。产品代码不变 |

逐项调用者影响见[窗口写历史路径的退役](../../architecture/ai/chat-persistence-boundary.done.md#窗口写历史路径的退役)。浏览器演示、内部 probe 与标题入口保留；桌面不再到达的窗口执行代码由 [ZP-2026-0197](../../tasks/doing/ZP-2026-0197-window-execution-path-cleanup.md) 清理。

## 已知边界与后续

- 窗口级故障场景只在调试构建上验证，没有在安装包内重放。
- 正式标识的安装器级原位升级 / 降级没有演练，属于[发行检查清单](../../ops/release-checklist.md)的真实包验收。
- DComp、Linux、Windows ARM64、发行 updater 与代码签名不在本次范围。官方 Anthropic 账号端点没有重验。
- 性能数字来自调试构建与回环夹具，样本小，只用于两条路径的相对比较。
- 登记但未修的产品行为：连接意图还在准备阶段时选中的附件会被输入区直接忽略，用户得不到反馈；`ops:chat-diagnostics --latest` 只挑出失败的尝试，成功的宿主轮次要按 requestId 查看。
- Windows 上 `cargo test --lib` 需要外部清单才能启动，以及 22 项只在 Windows 失败的既有测试，见「工程检查」。给库测试可执行文件嵌入清单（例如在 `build.rs` 里对测试目标一并链接）可以去掉这个手工步骤，没有在本任务里做。

## 工程检查

| 检查 | macOS | Windows x64 |
| --- | --- | --- |
| `npm test` | 452 个文件，6439 通过，12 跳过 | 未运行全量 |
| `npm run build` | 通过 | 通过，NSIS 构建的前置步骤 |
| `npm run docs:check` | 通过 | 未运行 |
| `cargo test --lib` | 866 通过，0 失败，20 忽略 | 880 项中 838 通过、22 失败、20 忽略，见下 |
| `cargo check --lib` | 通过，无警告 | 未单独运行 |

Windows 的 `cargo test --lib` 目前不能直接运行。库测试可执行文件没有嵌入 common-controls v6 清单，加载器把 `comctl32.dll` 解析到系统自带的旧版本，找不到 `TaskDialogIndirect`，进程以 `0xC0000139` 退出；应用主程序有这份清单，所以不受影响。做法是先 `cargo test --lib --no-run`，在生成的 `z_pet_lib-<hash>.exe` 旁放一份声明 `Microsoft.Windows.Common-Controls` 6.0 的同名 `.manifest`，并且要在首次启动前放好，再直接运行该文件。文件必须留在 cargo target 目录里：测试按可执行文件的位置判断是不是开发检出，挪到别处后随包运行时找不到，worker 相关测试会以 `pi-runtime-invalid` 失败。

这样处理后，在 `eeadeb9a` 上 `commands::chat_turns` 23 项、`commands::ai::chat_diagnostics` 14 项、`commands::ai::pi_transport` 42 项全部通过（另有 2 项忽略）。`pi_transport` 里有一条测试原先把私有 Node 写死成 macOS 的文件名，`eeadeb9a` 改成按平台取。全库 880 项里仍有 22 项失败，都在本任务没有触及的模块：11 项创建符号链接时报 1314（客户端没有所需的特权），7 项 profile 路径测试按 POSIX 路径写断言，其余 4 项（PATH 环境、图片素材导入、共享工作区校验、profile 导出清单）没有逐项定位。CI 在 Windows 上执行的 `cargo test … single_instance` 用的是同一个库测试可执行文件，值得维护者核对。
