export const VIEW_BOOTSTRAP_TIMEOUT_MS = 1500;

export async function resolveWithBootstrapTimeoutResult<T>(
	load: Promise<T>,
	fallback: T,
	timeoutMs = VIEW_BOOTSTRAP_TIMEOUT_MS,
): Promise<{ value: T; timedOut: boolean }> {
	return new Promise((resolve) => {
		let settled = false;
		const timeoutId = window.setTimeout(() => {
			if (settled) {
				return;
			}

			settled = true;
			resolve({ value: fallback, timedOut: true });
		}, timeoutMs);

		const settle = (value: T): void => {
			if (settled) {
				return;
			}

			settled = true;
			window.clearTimeout(timeoutId);
			resolve({ value, timedOut: false });
		};

		void load.then(settle).catch(() => {
			settle(fallback);
		});
	});
}

export async function resolveWithBootstrapTimeout<T>(
	load: Promise<T>,
	fallback: T,
	timeoutMs = VIEW_BOOTSTRAP_TIMEOUT_MS,
): Promise<T> {
	return (await resolveWithBootstrapTimeoutResult(load, fallback, timeoutMs)).value;
}
