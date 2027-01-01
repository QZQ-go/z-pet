import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const LOG_MAX_BYTES = 1024 * 1024;
const REQUEST_ORIGIN = "http://localhost";
const MODULE_PATH = /^\/(?:src|node_modules|@id|@vite)\/[\w./@-]{1,512}$/;
const MODULE_EXTENSION = /\.(?:[cm]?[jt]sx?|css|json)$/;
const VITE_504_REASONS = new Set([
	"Outdated Optimize Dep",
	"Optimize Deps Processing Error",
	"Outdated Request",
]);

function describeModuleUrl(target: string | undefined, isScript: boolean): string | undefined {
	const url = URL.parse(target ?? "", REQUEST_ORIGIN);
	if (!url || url.origin !== REQUEST_ORIGIN || !MODULE_PATH.test(url.pathname)) return;
	if (!isScript && !MODULE_EXTENSION.test(url.pathname) && !url.searchParams.has("import")
		&& url.pathname !== "/@vite/client") return;

	// Keep the optimized dependency's version without storing arbitrary query parameters.
	const version = url.searchParams.get("v");
	return version && /^[0-9a-f]{8}$/.test(version) ? url.pathname + "?v=" + version : url.pathname;
}

function appendDiagnostic(directory: string, port: number, line: string): void {
	mkdirSync(directory, { recursive: true });
	const file = join(directory, "vite-module-errors-" + port + ".jsonl");
	const fileSize = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
	if (fileSize + Buffer.byteLength(line) > LOG_MAX_BYTES) {
		renameSync(file, file + ".1");
	}
	appendFileSync(file, line, { encoding: "utf8", mode: 0o600 });
}

export function viteModuleDiagnostics(): Plugin {
	return {
		name: "z-pet-vite-module-diagnostics",
		apply: "serve",
		configureServer(server) {
			const directory = join(server.config.root, "logs");
			server.middlewares.use((request, response, next) => {
				const { method, url } = request;
				const port = request.socket.localPort;
				if (method === "GET" && port !== undefined) {
					// Install before Vite handles the request so early module failures are visible.
					response.once("finish", () => {
						const status = response.statusCode;
						if (status < 400) return;
						const moduleUrl = describeModuleUrl(url, request.headers["sec-fetch-dest"] === "script");
						if (!moduleUrl) return;

						const statusMessage = status === 504 && VITE_504_REASONS.has(response.statusMessage)
							? response.statusMessage
							: undefined;
						try {
							appendDiagnostic(directory, port, JSON.stringify({
								createdAt: new Date().toISOString(),
								pid: process.pid,
								port,
								moduleUrl,
								status,
								statusMessage,
							}) + "\n");
						} catch {
							server.config.logger.warnOnce("[z-pet] Could not write Vite module diagnostics.", { timestamp: true });
						}
					});
				}
				next();
			});
		},
	};
}
