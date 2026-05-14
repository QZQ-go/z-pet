import { readFileSync } from "node:fs";

const cssImportPattern = /^@import\s+["']([^"']+)["'];\s*$/gm;

export function readStylesheet(url: URL): string {
	const css = readFileSync(url, "utf8");

	return css.replace(cssImportPattern, (_statement, importPath: string) => {
		return readStylesheet(new URL(importPath, url));
	});
}
