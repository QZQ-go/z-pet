import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type ImportKind = "type" | "value";
const rendererModules = new Set(["./panels", "./app-rendering", "./app-render-model", "./app"]);

interface ImportEdge {
	specifier: string;
	name: string | null;
	kind: ImportKind;
}

function collectImports(fileName: string): ImportEdge[] {
	const source = readFileSync(resolve(process.cwd(), "src/console", fileName), "utf8");
	const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
	const imports: ImportEdge[] = [];

	function visit(node: ts.Node): void {
		if (ts.isImportDeclaration(node)) {
			const specifier = ts.isStringLiteralLike(node.moduleSpecifier)
				? node.moduleSpecifier.text
				: null;
			if (specifier) {
				const clause = node.importClause;
				if (!clause) {
					imports.push({ specifier, name: null, kind: "value" });
				} else if (clause.isTypeOnly) {
					imports.push({ specifier, name: null, kind: "type" });
				} else {
					if (clause.name) {
						imports.push({ specifier, name: clause.name.text, kind: "value" });
					}
					if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
						imports.push({ specifier, name: clause.namedBindings.name.text, kind: "value" });
					}
					if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
						for (const element of clause.namedBindings.elements) {
							imports.push({
								specifier,
								name: (element.propertyName ?? element.name).text,
								kind: element.isTypeOnly ? "type" : "value",
							});
						}
					}
				}
			}
		}

		if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
			const specifier = node.moduleSpecifier.text;
			if (node.isTypeOnly) {
				imports.push({ specifier, name: null, kind: "type" });
			} else if (node.exportClause && ts.isNamedExports(node.exportClause)) {
				for (const element of node.exportClause.elements) {
					imports.push({
						specifier,
						name: (element.propertyName ?? element.name).text,
						kind: element.isTypeOnly ? "type" : "value",
					});
				}
			} else {
				imports.push({ specifier, name: null, kind: "value" });
			}
		}

		if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
			imports.push({ specifier: node.argument.literal.text, name: null, kind: "type" });
		}

		if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
			const argument = node.arguments[0];
			if (argument && ts.isStringLiteralLike(argument)) {
				imports.push({ specifier: argument.text, name: null, kind: "value" });
			}
		}

		ts.forEachChild(node, visit);
	}

	visit(sourceFile);
	return imports;
}

function namedImports(edges: ImportEdge[], specifier: string, name: string): ImportEdge[] {
	return edges.filter((edge) => edge.specifier === specifier && edge.name === name);
}

describe("Console section and gallery contract boundaries", () => {
	it("keeps section validation and route types in the contract consumed by state and navigation", () => {
		const surfaceStateImports = collectImports("surface-state.ts");
		const preferencesStateImports = collectImports("preferences-state.ts");
		const navigationImports = collectImports("navigation.ts");
		expect(surfaceStateImports.filter((edge) => edge.specifier === "./panels")).toEqual([]);
		expect(surfaceStateImports.filter((edge) => rendererModules.has(edge.specifier))).toEqual([]);
		expect(preferencesStateImports.filter((edge) => rendererModules.has(edge.specifier))).toEqual([]);
		expect(namedImports(surfaceStateImports, "./section-contract", "isPetConsoleSection")).toEqual([
			{ specifier: "./section-contract", name: "isPetConsoleSection", kind: "value" },
		]);
		expect(namedImports(surfaceStateImports, "./section-contract", "PetConsoleSection")).toEqual([
			{ specifier: "./section-contract", name: "PetConsoleSection", kind: "type" },
		]);
		expect(namedImports(navigationImports, "./section-contract", "isPetConsoleSection")).toEqual([
			{ specifier: "./section-contract", name: "isPetConsoleSection", kind: "value" },
		]);
		expect(namedImports(navigationImports, "./section-contract", "PetConsoleSection")).toEqual([
			{ specifier: "./section-contract", name: "PetConsoleSection", kind: "type" },
		]);
	});

	it("keeps section metadata and navigation policy outside renderer markup", () => {
		const panelImports = collectImports("panels.ts");
		const sectionContractImports = collectImports("section-contract.ts");
		const rendererImports = collectImports("app-rendering.ts");

		expect(namedImports(panelImports, "./section-contract", "PET_CONSOLE_NAV_SECTIONS")).toEqual([
			{ specifier: "./section-contract", name: "PET_CONSOLE_NAV_SECTIONS", kind: "value" },
		]);
		expect(namedImports(panelImports, "./section-contract", "PET_CONSOLE_NAV_GROUPS")).toEqual([
			{ specifier: "./section-contract", name: "PET_CONSOLE_NAV_GROUPS", kind: "value" },
		]);
		expect(namedImports(panelImports, "./section-contract", "isConsoleNavigationSectionActive")).toEqual([
			{ specifier: "./section-contract", name: "isConsoleNavigationSectionActive", kind: "value" },
		]);
		expect(sectionContractImports.some((edge) => rendererModules.has(edge.specifier))).toBe(false);
		expect(namedImports(rendererImports, "./section-contract", "getPetConsoleSectionMeta")).toEqual([
			{ specifier: "./section-contract", name: "getPetConsoleSectionMeta", kind: "value" },
		]);
	});

	it("keeps gallery filter and delete request contracts independent of state and markup modules", () => {
		const surfaceStateImports = collectImports("surface-state.ts");
		const panelImports = collectImports("panels.ts");
		const galleryContractImports = collectImports("gallery-contract.ts");

		expect(surfaceStateImports.filter((edge) => edge.specifier === "./gallery-contract").every((edge) => edge.kind === "type")).toBe(true);
		expect(namedImports(panelImports, "./gallery-contract", "PetGallerySourceFilter")).toEqual([
			{ specifier: "./gallery-contract", name: "PetGallerySourceFilter", kind: "type" },
		]);
		expect(namedImports(panelImports, "./gallery-contract", "PetGalleryUsageFilter")).toEqual([
			{ specifier: "./gallery-contract", name: "PetGalleryUsageFilter", kind: "type" },
		]);
		expect(panelImports.filter((edge) => edge.specifier === "./surface-state")).toEqual([]);
		expect(galleryContractImports.filter((edge) => edge.specifier === "./panels" || edge.specifier === "./surface-state")).toEqual([]);
	});
});
