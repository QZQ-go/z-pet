/**
 * ZP-2026-0160：测试 mount 实例登记。
 *
 * 大型 DOM 套件（console / chat）里多数用例直接丢弃 mount 返回的 cleanup，
 * 全局 listener 与订阅会跨用例保留旧 root。用例内通过 mount 包装函数登记每次
 * mount 的清理，afterEach 先逆序释放所有实例，再恢复 timers / globals：
 *
 * - 手动调用过 cleanup / dispose 的实例不会重复执行有副作用的清理；
 * - 断言失败路径同样由 afterEach 兜底释放；
 * - 返回的清理函数保持 `() => void` 接口，调用方无感。
 */
export interface TrackedMountRegistry {
	/** 包装一次 mount 的清理；手动调用与兜底释放都只生效一次。 */
	track(cleanup: () => void): () => void;
	/** afterEach 兜底：逆序释放当前用例登记的全部实例并清空登记。 */
	releaseAll(): void;
}

export function createTrackedMountRegistry(): TrackedMountRegistry {
	const releases: Array<() => void> = [];

	return {
		track(cleanup: () => void): () => void {
			let released = false;
			const release = (): void => {
				if (released) {
					return;
				}
				released = true;
				cleanup();
			};
			releases.push(release);
			return release;
		},
		releaseAll(): void {
			for (let index = releases.length - 1; index >= 0; index -= 1) {
				releases[index]();
			}
			releases.length = 0;
		},
	};
}
