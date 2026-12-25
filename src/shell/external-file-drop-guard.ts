/**
 * 宿主关闭 Tauri 的原生 drag-drop handler 后（见 `windowing.rs` 的 `build_tool_window` 与
 * `tauri.conf.json` 的 `dragDropEnabled: false`），拖入窗口的外部文件回落到 WebView 默认行为：
 * 页面没有接收时，Chromium 系会直接把 WebView 导航到 file://，桌宠或工具窗就此离开应用页面。
 * 这里只拦截携带文件的拖放（`dataTransfer.types` 含 "Files"），页内 HTML5 拖放（模型池排序）
 * 不受影响；原生 `<input type="file">` 的拖入赋值仍交给浏览器默认处理。
 */
export function isExternalFileDrag(dataTransfer: Pick<DataTransfer, 'types'> | null | undefined): boolean {
  return Array.from(dataTransfer?.types ?? []).includes('Files');
}

function isNativeFileInputTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input[type="file"]') !== null;
}

export function installExternalFileDropGuard(target: Pick<Window, 'addEventListener'> = window): () => void {
  const controller = new AbortController();
  // dragover 不取消时浏览器根本不会派发 drop，所以两个阶段都要拦。
  const prevent = (event: DragEvent) => {
    if (isNativeFileInputTarget(event.target) || !isExternalFileDrag(event.dataTransfer)) return;
    event.preventDefault();
  };
  target.addEventListener('dragover', prevent, { signal: controller.signal });
  target.addEventListener('drop', prevent, { signal: controller.signal });
  return () => controller.abort();
}
