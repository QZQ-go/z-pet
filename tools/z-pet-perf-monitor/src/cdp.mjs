import http from "node:http";

export async function listCdpTargets({ port }) {
	return new Promise((resolve, reject) => {
		http.get(`http://127.0.0.1:${port}/json/list`, (response) => {
			let body = "";
			response.on("data", (chunk) => {
				body += chunk;
			});
			response.on("end", () => {
				try {
					resolve(JSON.parse(body));
				} catch (error) {
					reject(error);
				}
			});
		}).on("error", reject);
	});
}

export async function connectCdpTarget({ port, targetUrl }) {
	if (typeof WebSocket === "undefined") {
		throw new Error("Node.js global WebSocket is unavailable; use Node.js 22 or newer");
	}
	const targets = await listCdpTargets({ port });
	const target = targets.find((candidate) => candidate.type === "page" && candidate.url === targetUrl);
	if (!target) {
		throw new Error(`CDP target not found on port ${port}: ${targetUrl}`);
	}

	const socket = new WebSocket(target.webSocketDebuggerUrl);
	let nextId = 0;
	const pending = new Map();
	socket.addEventListener("message", (event) => {
		const message = JSON.parse(String(event.data));
		if (!message.id || !pending.has(message.id)) {
			return;
		}
		const request = pending.get(message.id);
		pending.delete(message.id);
		if (message.error) {
			request.reject(new Error(JSON.stringify(message.error)));
		} else {
			request.resolve(message.result);
		}
	});
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});

	const call = (method, params = {}) => new Promise((resolve, reject) => {
		const id = ++nextId;
		pending.set(id, { resolve, reject });
		socket.send(JSON.stringify({ id, method, params }));
	});
	const evaluate = async (expression, awaitPromise = false) => {
		const result = await call("Runtime.evaluate", {
			expression,
			awaitPromise,
			returnByValue: true,
		});
		if (result.exceptionDetails) {
			throw new Error(
				result.exceptionDetails.description
					|| result.exceptionDetails.text
					|| "Runtime.evaluate failed",
			);
		}
		return result.result?.value;
	};

	return {
		evaluate,
		close() {
			socket.close();
		},
	};
}

export async function invokeTauri(cdp, command, payload = undefined) {
	const payloadJson = payload === undefined ? "undefined" : JSON.stringify(payload);
	return cdp.evaluate(
		`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${payloadJson})`,
		true,
	);
}
