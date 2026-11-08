/**
 * 控制台主滚动域的滚动状态。
 *
 * sticky 页头（AI 设置）需要在滚动后补底边与渐隐，避免卡片行滑到页头下方时
 * 半截可点内容（例如卡片自己的「添加模型」）和页头动作读成重复按钮。
 * 只写 `data-console-main-scrolled`，不持有其他状态；页面切换后无需清理。
 */
export function syncConsoleMainScrolled(main: HTMLElement): void {
	main.dataset.consoleMainScrolled = main.scrollTop > 0 ? "true" : "false";
}
