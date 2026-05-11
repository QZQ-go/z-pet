export const VIEW_BOOTSTRAP_TIMEOUT_MS = 1500;

export async function resolveWithBootstrapTimeout<T>(
	load: Promise<T>,
	fallback: T,
	timeoutMs = VIEW_BOOTSTRAP_TIMEOUT_MS,
): Promise<T> {
	return new Promise<T>((resolve) => {
		let settled = false;
		const timeoutId = window.setTimeout(() => {
			if (settled) {
				return;
			}

			settled = true;
			resolve(fallback);
		}, timeoutMs);

		const settle = (value: T): void => {
			if (settled) {
				return;
			}

			settled = true;
			window.clearTimeout(timeoutId);
			resolve(value);
		};

		void load.then(settle).catch(() => {
			settle(fallback);
		});
	});
}
