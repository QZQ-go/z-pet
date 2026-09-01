# DComp spike「全透明」结案复盘（2026-08-28）

## 背景

`feature/dcomp-revival` 的 DirectComposition 子 spike 自 2026-06-27 起停滞：当时的结论是「DComp HWND 可见、输入图约 3 万非透明像素，但对 HWND 区域截图只见桌面，失败点在 Rust DComp surface / visual 呈现层」。2026-08-28 本次验证推翻了「渲染层全透明」这一定性：**DComp + D2D 管线端到端可用**，真实阻塞在别处。

## 本次证据链

按验证顺序：

1. **attach 实际在失败，而非呈现透明。** 诊断库 `native-pet-surface-spike` 记录 `open_native_pet_dcomp_surface_spike` 返回 error：前端 `getImageData` 抛 `SecurityError`（canvas 跨域污染）。原因：激活套组是导入套组，图片走 `http://asset.localhost/`，`loadImageElement` 未设 `crossOrigin="anonymous"`。修复后 attach 成功。
2. **「缺 D2D 批次」假设被证伪。** 给 `IDCompositionSurface::BeginDraw` 返回的 context 补 `BeginDraw/EndDraw` 后，`EndDraw` 返回 `D2DERR_WRONG_STATE (0x88990001)`——DComp 返回的 context **已处于打开的 D2D 批次中**，绘制命令由 `IDCompositionSurface::EndDraw` 统一提交。原始调用约定是对的，已回退并在代码注释中记录该约束。
3. **PrintWindow 内容探针。** 用 `PrintWindow(PW_RENDERFULLCONTENT)` 直接渲染窗口内容：solid-clear 与 bitmap 两模式均 4096/4096 纯红像素——surface 内容合成完整，位图上传、预乘 BGRA、visual 树全部正确。
4. **应用本体 + 用户目视（最终裁决）。** `ZPET_DCOMP_SOLID_SMOKE=1`（新增 dev 开关，整面不透明纯色，把「批次/合成问题」与「位图上传问题」拆开验证）下用户确认红方块可见；关闭开关后用户确认 bundled feedback-head-pat sprite 以**透明背景**叠加在 WebView 桌宠上方——逐像素 alpha 正确。诊断记录 attach 成功（`supported:true, frameCount:2, 246x344`）。

## 六月结论重评

渲染管线用与六月等价的绘制代码（本次实验后已回退到原约定）通过了端到端可见性验证，因此六月「对 HWND 区域截图只见桌面」高度疑似 **DPI 虚拟化测量伪影**（本机 175%，非 DPI 感知进程读取的窗口矩形与真实物理坐标错位，截图区域没对准窗口）。与 `machine-environment-quirks` 中「PowerShell 矩形读取被虚拟化」一致。教训：**可见性结论必须以用户目视或 DPI 感知进程的对齐采样为准，不能信单一非感知工具的矩形截图。**

## 未解之谜（影响未来探针方式）

cargo 测试二进制创建的窗口——包括普通 GDI 置顶 popup——不上屏（用户目视与两路采样一致），而同一 shell 启动的 `z-pet.exe` 应用窗口正常上屏；原因未查明。结论：**原生窗口可见性验证不要在 `cargo test` 里做，用应用本体（`VITE_ZPET_NATIVE_SURFACE_SPIKE=dcomp` dev 实例）+ 用户目视/PrintWindow 探针。**

## 已知的次生问题（不阻塞渲染验证）

- **启动竞态**：宠物主窗口 reveal 发出的 `visible` 可见性事件会被 `native-renderer-controller` 当作 user-show-intent 释放原生 spike（`src/pet-app/native-renderer-controller.ts` 的 `onVisibilityChanged` 分支）。attach 若慢于 reveal 即被回退，实测约 5 秒内窗口被关闭；attach 快时（纯色轮）则存活。属共享控制器逻辑，交由 native-frame-baking 主线或 develop 汇合时统一处理。
- spike 静态显示的是 back 素材（`AddVisual(back, insertAbove=true, front)` 使 back 叠在 front 上），且固定使用 bundled 素材不跟随激活套组；flip transform 仍处禁用状态——均为 spike 范围内的已知设计，留待 Wave 2/3。

## 实例轮替协议执行记录

按双分支约定执行：使用前探测端口 1420 与 `z-pet.exe`（期间另一分支取用实例时主动让出，未竞争）；效果采集完成（两轮目视确认）后立即 taskkill 应用、清理 vite 孤儿进程、确认端口释放。

## 保留下来的代码

- `src/shell/native-pet-surface-spike.ts`：`loadImageElement` 设置 `crossOrigin="anonymous"`（与 Route A wave 1 同源问题的独立同构修复，develop 汇合时去重）。
- `src-tauri/src/platform/native_pet_dcomp_surface.rs`：`ZPET_DCOMP_SOLID_SMOKE=1` 纯色 smoke 开关（Wave 1 可见性门槛工具）+ D2D 批次约束注释；临时探针测试已全部移除。

## 下一步

- Wave 2：真实套组素材位图 + 透明边缘质量（黑边/白边检查）。
- Wave 3：启用 flip transform，与 `UpdateLayeredWindow` 路线做同机 A/B（空闲 <3% GPU 判断线）。
