export function formatDuration(milliseconds: number): string {
	const seconds = milliseconds / 1000;
	return Number.isInteger(seconds)
		? `${seconds.toFixed(0)}s`
		: `${seconds.toFixed(1)}s`;
}

export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
