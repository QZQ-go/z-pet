import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type DependencyKind = "type" | "value";

interface ModuleDependency {
	sourceFile: string;
	targetDirectory: string;
	moduleSpecifier: string;
	kind: DependencyKind;
	line: number;
}

const repositoryRoot = resolve(process.cwd());
const sourceRoot = resolve(repositoryRoot, "src");
const domainCoreDirectories = new Set(["ai", "asset-store", "runtime", "state", "suite"]);
const surfaceDirectories = new Set(["bootstrap", "console", "pet-app", "playground"]);
const actionAuthoringConsoleAdapterAllowlist = new Set([
	"src/action-authoring/action-workflow-workspace.ts|../console/rendering|value",
	"src/action-authoring/action-workflow-workspace.ts|../console/select-menu|value",
	"src/action-authoring/action-workflow-workspace.ts|../console/select-menu|type",
	"src/action-authoring/action-workflow-workspace.ts|../console/workspace-header-actions|value",
	"src/action-authoring/blueprint-action-inspector.ts|../console/rendering|value",
]);

function topLevelDirectory(filePath: string): string {
	const relativePath = relative(sourceRoot, resolve(repositoryRoot, filePath));
	return relativePath.split(sep)[0] ?? "";
}

function moduleTargetDirectory(sourceFile: string, moduleSpecifier: string): string | null {
	if (!moduleSpecifier.startsWith(".")) {
		return null;
	}

	const absoluteTarget = resolve(dirname(resolve(repositoryRoot, sourceFile)), moduleSpecifier);
	const relativeTarget = relative(sourceRoot, absoluteTarget);
	if (relativeTarget === ".." || relativeTarget.startsWith(`..${sep}`)) {
		return null;
	}

	return relativeTarget.split(sep)[0] ?? "";
}

function importClauseKinds(clause: ts.ImportClause | undefined): DependencyKind[] {
	if (!clause || clause.isTypeOnly) {
		return clause?.isTypeOnly ? ["type"] : ["value"];
	}

	const kinds = new Set<DependencyKind>();
	if (clause.name) {
		kinds.add("value");
	}

	if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
		kinds.add("value");
	}

	if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
		if (clause.namedBindings.elements.length === 0) {
			kinds.add("value");
		}
		for (const specifier of clause.namedBindings.elements) {
			kinds.add(specifier.isTypeOnly ? "type" : "value");
		}
	}

	return kinds.size === 0 ? ["value"] : [...kinds];
}

function exportClauseKinds(node: ts.ExportDeclaration): DependencyKind[] {
	if (node.isTypeOnly) {
		return ["type"];
	}

	if (!node.exportClause || ts.isNamespaceExport(node.exportClause)) {
		return ["value"];
	}

	if (node.exportClause.elements.length === 0) {
		return ["value"];
	}

	return [...new Set(node.exportClause.elements.map((specifier) =>
		specifier.isTypeOnly ? "type" : "value",
	))];
}

function literalModuleSpecifier(node: ts.Expression | ts.ModuleName | undefined): string | null {
	if (node && ts.isStringLiteralLike(node)) {
		return node.text;
	}
	return null;
}

function collectDependencies(sourceFile: string, text: string): ModuleDependency[] {
	const parsed = ts.createSourceFile(sourceFile, text, ts.ScriptTarget.Latest, true);
	const dependencies: ModuleDependency[] = [];
	const addDependency = (specifier: string, kind: DependencyKind, node: ts.Node) => {
		const targetDirectory = moduleTargetDirectory(sourceFile, specifier);
		if (!targetDirectory) {
			return;
		}
		dependencies.push({
			sourceFile,
			targetDirectory,
			moduleSpecifier: specifier,
			kind,
			line: parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1,
		});
	};

	function visit(node: ts.Node): void {
		if (ts.isImportDeclaration(node)) {
			const specifier = literalModuleSpecifier(node.moduleSpecifier);
			if (specifier) {
				for (const kind of importClauseKinds(node.importClause)) {
					addDependency(specifier, kind, node);
				}
			}
		}

		if (
			ts.isImportEqualsDeclaration(node) &&
			ts.isExternalModuleReference(node.moduleReference)
		) {
			const specifier = literalModuleSpecifier(node.moduleReference.expression);
			if (specifier) {
				addDependency(specifier, node.isTypeOnly ? "type" : "value", node);
			}
		}

		if (ts.isExportDeclaration(node)) {
			const specifier = literalModuleSpecifier(node.moduleSpecifier);
			if (specifier) {
				for (const kind of exportClauseKinds(node)) {
					addDependency(specifier, kind, node);
				}
			}
		}

		if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword
		) {
			const specifier = literalModuleSpecifier(node.arguments[0]);
			if (specifier) {
				addDependency(specifier, "value", node);
			}
		}

		if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
			const specifier = literalModuleSpecifier(node.argument.literal);
			if (specifier) {
				addDependency(specifier, "type", node);
			}
		}

		ts.forEachChild(node, visit);
	}

	visit(parsed);
	return dependencies;
}

function productionSourceFiles(directory: string): string[] {
	const absoluteDirectory = resolve(sourceRoot, directory);
	return readdirSync(absoluteDirectory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
		.map((entry) => resolve(entry.parentPath, entry.name))
		.filter((filePath) => !filePath.endsWith(".test.ts") && !filePath.endsWith(".d.ts"))
		.map((filePath) => relative(repositoryRoot, filePath).split(sep).join("/"));
}

function sourceDependencies(sourceFiles: string[]): ModuleDependency[] {
	return sourceFiles.flatMap((sourceFile) =>
		collectDependencies(sourceFile, readFileSync(resolve(repositoryRoot, sourceFile), "utf8")),
	);
}

function findBoundaryViolations(dependencies: ModuleDependency[]): string[] {
	return dependencies.flatMap((dependency) => {
		const sourceDirectory = topLevelDirectory(dependency.sourceFile);
		if (
			domainCoreDirectories.has(sourceDirectory) &&
			surfaceDirectories.has(dependency.targetDirectory)
		) {
			return [`${dependency.sourceFile}:${dependency.line} ${dependency.kind} → ${dependency.targetDirectory}`];
		}

		if (sourceDirectory === "console" && dependency.targetDirectory === "playground") {
			return [`${dependency.sourceFile}:${dependency.line} ${dependency.kind} → playground`];
		}

		if (sourceDirectory === "suite" && dependency.targetDirectory === "state") {
			return [`${dependency.sourceFile}:${dependency.line} ${dependency.kind} → ${dependency.moduleSpecifier}`];
		}

		return [];
	});
}

function unapprovedActionAuthoringConsoleImports(dependencies: ModuleDependency[]): string[] {
	return dependencies.flatMap((dependency) => {
		if (
			topLevelDirectory(dependency.sourceFile) !== "action-authoring" ||
			dependency.targetDirectory !== "console"
		) {
			return [];
		}

		const edge = `${dependency.sourceFile}|${dependency.moduleSpecifier}|${dependency.kind}`;
		return actionAuthoringConsoleAdapterAllowlist.has(edge) ? [] : [edge];
	});
}

describe("module import boundaries", () => {
	it("classifies type-only, value, mixed, re-export, and literal dynamic imports", () => {
		const dependencies = collectDependencies("src/console/example.ts", `
			import type { Model } from "../state/model";
			export type { Contract } from "../suite/contract";
			export * from "../bootstrap/all";
			import Legacy = require("../state/legacy");
			import { type Snapshot, render } from "../action-authoring/workspace";
			export { type Projection, createProjection } from "../runtime/projection";
			const view = import("../playground/view");
			type DeferredView = import("../playground/types").View;
			const computed = import(viewPath);
		`);

		expect(dependencies.map(({ targetDirectory, kind }) => [targetDirectory, kind])).toEqual([
			["state", "type"],
			["suite", "type"],
			["bootstrap", "value"],
			["state", "value"],
			["action-authoring", "type"],
			["action-authoring", "value"],
			["runtime", "type"],
			["runtime", "value"],
			["playground", "value"],
			["playground", "type"],
		]);
	});

	it("allows feature and domain contracts while rejecting surface and composition dependencies from core", () => {
		const allowed = [
			...collectDependencies("src/console/render.ts", 'import { render } from "../action-authoring/workspace";'),
			...collectDependencies("src/state/preferences.ts", 'import type { Suite } from "../suite/model";'),
		];
		const rejected = [
			...collectDependencies("src/console/render.ts", 'import type { Demo } from "../playground/demo";'),
			...collectDependencies("src/runtime/model.ts", 'import { mount } from "../console/app";'),
			...collectDependencies("src/state/bootstrap.ts", 'import { isTauri } from "../pet-app/runtime-environment";'),
		];

		expect(findBoundaryViolations(allowed)).toEqual([]);
		expect(findBoundaryViolations(rejected)).toEqual([
			"src/console/render.ts:1 type → playground",
			"src/runtime/model.ts:1 value → console",
		"src/state/bootstrap.ts:1 value → pet-app",
		]);
	});

	it("lets preferences consume suite contracts and rejects suite dependencies on state", () => {
		const allowed = collectDependencies("src/state/preferences.ts", [
			'import type { PetSuite } from "../suite/pet-suite-model";',
			'import { sanitizeSuite } from "../suite/pet-suite-normalization";',
		].join("\n"));
		const rejected = collectDependencies("src/suite/package.ts", [
			'import type { PreferencesSnapshot } from "../state/pet-preferences-repository";',
			'export { sanitizePetPreferences } from "../state/pet-preferences";',
			'type Preferences = import("../state/pet-preferences").PetPreferences;',
			'const journal = import("../state/pet-preferences-imports-journal");',
		].join("\n"));

		expect(findBoundaryViolations(allowed)).toEqual([]);
		expect(findBoundaryViolations(rejected)).toEqual([
			"src/suite/package.ts:1 type → ../state/pet-preferences-repository",
			"src/suite/package.ts:2 value → ../state/pet-preferences",
			"src/suite/package.ts:3 type → ../state/pet-preferences",
			"src/suite/package.ts:4 value → ../state/pet-preferences-imports-journal",
		]);
	});

	it("keeps the authoring feature's console primitive exception explicit and narrow", () => {
		const allowed = collectDependencies(
			"src/action-authoring/action-workflow-workspace.ts",
			'import { render } from "../console/rendering";',
		);
		const rejected = collectDependencies(
			"src/action-authoring/action-workflow-workspace.ts",
			'import { mountPetConsoleApp } from "../console/app";',
		);

		expect(unapprovedActionAuthoringConsoleImports(allowed)).toEqual([]);
		expect(unapprovedActionAuthoringConsoleImports(rejected)).toEqual([
			"src/action-authoring/action-workflow-workspace.ts|../console/app|value",
		]);

		const authoringDependencies = sourceDependencies(productionSourceFiles("action-authoring"));
		const actualAllowlist = authoringDependencies
			.filter((dependency) => dependency.targetDirectory === "console")
			.map((dependency) =>
				`${dependency.sourceFile}|${dependency.moduleSpecifier}|${dependency.kind}`,
			)
			.sort();
		expect(actualAllowlist).toEqual([...actionAuthoringConsoleAdapterAllowlist].sort());
	});

	it("keeps production core and console imports within the recorded policy", () => {
		const sourceFiles = [
			...productionSourceFiles("runtime"),
			...productionSourceFiles("state"),
			...productionSourceFiles("suite"),
			...productionSourceFiles("asset-store"),
			...productionSourceFiles("console"),
			...productionSourceFiles("ai"),
		];

		expect(findBoundaryViolations(sourceDependencies(sourceFiles))).toEqual([]);
	});
});
