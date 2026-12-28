import { readdirSync, readFileSync } from "node:fs";
import { posix, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type DependencyKind = "type" | "value";

interface ModuleDependency {
	sourceFile: string;
	targetDirectory: string;
	targetModule: string;
	moduleSpecifier: string;
	kind: DependencyKind;
	line: number;
}

const repositoryRoot = resolve(process.cwd());
const sourceRoot = resolve(repositoryRoot, "src");
const domainCoreDirectories = new Set(["ai", "asset-store", "runtime", "state", "suite"]);
const surfaceDirectories = new Set(["bootstrap", "console", "pet-app", "playground"]);
const compositionEntrypoints = new Map([
	["src/main", "bootstrap"],
	["src/pet-app", "pet-app"],
	["src/pet-console-app", "console"],
	["src/pet-console-bootstrap", "bootstrap"],
	["src/pet-control-surface", "pet-app"],
	["src/pet-layout", "pet-app"],
]);
const restrictedTargets = new Map<string, ReadonlySet<string>>([
	["ai", new Set(["state", "suite"])],
	["console", new Set(["playground"])],
	["gallery", new Set(["state"])],
	["runtime", new Set(["state", "suite"])],
	["state", new Set(["ai", "gallery", "shell", "@tauri-apps"])],
	["suite", new Set(["ai", "runtime", "state", "shell", "@tauri-apps"])],
]);

const companionContracts = new Set(["src/ai/pet-ai-persona", "src/ai/pet-knowledge-skill"]);
const allowedContractModules = new Map([
	["state|ai", companionContracts],
	["suite|ai", companionContracts],
	["suite|runtime", new Set([
		"src/runtime/pet-action-template-registry",
		"src/runtime/pet-applied-actions",
		"src/runtime/pet-idle-motion-style",
		"src/runtime/pet-motion-contract",
		"src/runtime/pet-motion-lifecycle",
		"src/runtime/pet-runtime-contract",
	])],
]);

// File, resolved module path (or package specifier), and syntactic dependency kind.
const allowedEdges = new Set([
	// Action authoring uses shared console primitives and the suite-to-runtime projection.
	"src/action-authoring/action-workflow-workspace.ts|src/console/rendering|value",
	"src/action-authoring/blueprint-action-inspector.ts|src/console/select-menu|value",
	"src/action-authoring/blueprint-action-inspector.ts|src/console/select-menu|type",
	"src/action-authoring/action-workflow-workspace.ts|src/console/workspace-header-actions|value",
	"src/action-authoring/blueprint-action-inspector.ts|src/console/rendering|value",
	"src/action-authoring/pet-action-workflow-preview.ts|src/pet-app/runtime-projection|value",
	// The preview window reads preferences through the state owner.
	"src/gallery/pet-gallery-preview-app.ts|src/state/pet-preferences-types|type",
	"src/gallery/pet-gallery-preview-app.ts|src/state/pet-preferences-bootstrap|value",
	// AI consumes the suite's capability vocabulary.
	"src/ai/ai-gateway.ts|src/suite/pet-action-capability-registry|value",
	"src/ai/emoji-emotion-router.ts|src/suite/pet-action-capability-registry|type",
	"src/ai/pet-action-dispatcher.ts|src/suite/pet-action-capability-registry|type",
	"src/ai/pet-action-dispatcher.ts|src/suite/pet-action-capability-registry|value",
	// Runtime borrows suite DTO types.
	"src/runtime/pet-runtime-contract.ts|src/suite/pet-trigger-semantics|type",
	"src/runtime/pet-runtime-projection.ts|src/suite/pet-action-capability-registry|type",
	"src/runtime/pet-runtime-projection.ts|src/suite/pet-action-editor-model|type",
	"src/runtime/pet-runtime-projection.ts|src/suite/pet-action-routes|type",
	"src/runtime/pet-runtime-projection.ts|src/suite/pet-speech-pose|type",
	// Runtime uses compatibility constants for preferences divider limits.
	"src/runtime/pet-feedback-target.ts|src/state/pet-preferences|value",
	"src/runtime/pet-runtime.ts|src/state/pet-preferences|value",
	// Native adapters used by suite packages, installation, and preference persistence.
	"src/state/pet-preferences-bootstrap.ts|src/shell/runtime-environment|value",
	"src/state/pet-preferences-imports-journal.ts|@tauri-apps/api/core|value",
	"src/state/pet-preferences-legacy-recovery.ts|@tauri-apps/api/core|value",
	"src/state/pet-preferences-service-operations.ts|@tauri-apps/api/core|value",
	"src/state/pet-preferences-tauri-repository.ts|@tauri-apps/api/core|value",
	"src/state/pet-preferences-tauri-repository.ts|@tauri-apps/api/event|type",
	"src/state/pet-preferences-tauri-repository.ts|@tauri-apps/api/event|value",
	"src/state/tauri-pet-suite-handoff.ts|@tauri-apps/api/core|value",
	"src/suite/pet-install-job-client.ts|@tauri-apps/api/core|value",
	"src/suite/pet-install-job-client.ts|@tauri-apps/api/event|type",
	"src/suite/pet-install-job-client.ts|@tauri-apps/api/event|value",
	"src/suite/pet-management-client.ts|@tauri-apps/api/core|value",
	"src/suite/pet-management-client.ts|@tauri-apps/api/event|type",
	"src/suite/pet-management-client.ts|@tauri-apps/api/event|value",
	"src/suite/pet-suite-package-install-service.ts|@tauri-apps/api/core|value",
	"src/suite/pet-suite-package-open.ts|@tauri-apps/plugin-dialog|value",
	"src/suite/pet-suite-package-open.ts|src/shell/tauri-command-policy|value",
	"src/suite/pet-suite-package-save.ts|@tauri-apps/plugin-dialog|value",
	"src/suite/pet-suite-package-save.ts|src/shell/tauri-command-policy|value",
]);

function moduleDirectory(modulePath: string): string {
	return compositionEntrypoints.get(modulePath.replace(/\.[jt]sx?$/, "")) ?? modulePath.split("/")[1];
}

function moduleTarget(
	sourceFile: string,
	moduleSpecifier: string,
): Pick<ModuleDependency, "targetDirectory" | "targetModule"> | null {
	if (moduleSpecifier.startsWith("@tauri-apps/")) {
		return { targetDirectory: "@tauri-apps", targetModule: moduleSpecifier };
	}

	const path = moduleSpecifier.split(/[?#]/, 1)[0];
	const suffix = moduleSpecifier.slice(path.length);
	let targetPath: string;
	if (path.startsWith("./") || path.startsWith("../")) {
		targetPath = posix.join(posix.dirname(sourceFile), path);
	} else if (path.startsWith("/") && !path.startsWith("//")) {
		targetPath = posix.normalize(path).slice(1);
	} else {
		return null;
	}

	if (!targetPath.startsWith("src/")) {
		return null;
	}

	const targetModule = targetPath.replace(/\.[jt]sx?$/, "");
	return { targetDirectory: moduleDirectory(targetModule), targetModule: targetModule + suffix };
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
		const target = moduleTarget(sourceFile, specifier);
		if (!target) {
			return;
		}
		dependencies.push({
			sourceFile,
			...target,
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

function productionSourceFiles(): string[] {
	return readdirSync(sourceRoot, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
		.filter((entry) => !/\.(test|spec|d)\.tsx?$/.test(entry.name))
		.map((entry) => resolve(entry.parentPath, entry.name))
		.map((filePath) => relative(repositoryRoot, filePath).split(sep).join("/"));
}

function sourceDependencies(sourceFiles: string[]): ModuleDependency[] {
	return sourceFiles.flatMap((sourceFile) =>
		collectDependencies(sourceFile, readFileSync(resolve(repositoryRoot, sourceFile), "utf8")),
	);
}

function isRestrictedDependency({ sourceFile, targetDirectory }: ModuleDependency): boolean {
	const sourceDirectory = moduleDirectory(sourceFile);
	return (
		((domainCoreDirectories.has(sourceDirectory) || sourceDirectory === "action-authoring") &&
			surfaceDirectories.has(targetDirectory)) ||
		(restrictedTargets.get(sourceDirectory)?.has(targetDirectory) ?? false)
	);
}

function edgeKey({ sourceFile, targetModule, kind }: ModuleDependency): string {
	return `${sourceFile}|${targetModule}|${kind}`;
}

function isAllowedDependency(dependency: ModuleDependency): boolean {
	const { sourceFile, targetDirectory, targetModule } = dependency;
	const contractModules = allowedContractModules.get(`${moduleDirectory(sourceFile)}|${targetDirectory}`);
	return (contractModules?.has(targetModule) ?? false) || allowedEdges.has(edgeKey(dependency));
}

function findBoundaryViolations(dependencies: ModuleDependency[]): string[] {
	return dependencies
		.filter((dependency) => isRestrictedDependency(dependency) && !isAllowedDependency(dependency))
		.map(({ sourceFile, line, kind, moduleSpecifier }) => `${sourceFile}:${line} ${kind} → ${moduleSpecifier}`);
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
			"src/console/render.ts:1 type → ../playground/demo",
			"src/runtime/model.ts:1 value → ../console/app",
			"src/state/bootstrap.ts:1 value → ../pet-app/runtime-environment",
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

	it.each([
		{
			name: "gallery preview reads the preferences contract",
			source: "src/gallery/pet-gallery-preview-app.ts",
			allowed: 'import type { PetPreferences } from "../state/pet-preferences-types";',
			rejected: 'export * from "../state/pet-preferences-types";',
			error: "value → ../state/pet-preferences-types",
		},
		{
			name: "preferences own the gallery usage projection",
			source: "src/state/pet-preferences-service-operations.ts",
			allowed: 'import { collectGalleryAssetUsage } from "./pet-gallery-usage";',
			rejected: 'const gallery = import("../gallery/pet-gallery-preview-app");',
			error: "value → ../gallery/pet-gallery-preview-app",
		},
		{
			name: "AI consumes the suite capability vocabulary",
			source: "src/ai/ai-gateway.ts",
			allowed: 'import { getPetActionCapabilityLabel } from "../suite/pet-action-capability-registry";',
			rejected: 'export type { PetSuite } from "../suite/pet-suite-model";',
			error: "type → ../suite/pet-suite-model",
		},
		{
			name: "AI router cannot read preferences",
			source: "src/ai/emoji-emotion-router.ts",
			allowed: 'type Token = import("../suite/pet-action-capability-registry").PetActionCapabilityToken;',
			rejected: 'type Preferences = import("../state/pet-preferences-types").PetPreferences;',
			error: "type → ../state/pet-preferences-types",
		},
		{
			name: "state persists AI-owned companion configuration",
			source: "src/state/pet-preferences-types.ts",
			allowed: 'import type { PetAiPersona } from "../ai/pet-ai-persona";',
			rejected: 'import type { AiTextStreamRunner } from "../ai/ai-gateway";',
			error: "type → ../ai/ai-gateway",
		},
		{
			name: "suite serializes AI-owned companion configuration",
			source: "src/suite/pet-suite-portable.ts",
			allowed: 'import { clonePetKnowledgeSkill } from "../ai/pet-knowledge-skill";',
			rejected: 'const gateway = import("../ai/ai-gateway");',
			error: "value → ../ai/ai-gateway",
		},
		{
			name: "suite uses runtime's playback contracts",
			source: "src/suite/pet-action-editor-model.ts",
			allowed: 'import { getRequiredMotionDurationMsForPresets } from "../runtime/pet-motion-contract";',
			rejected: 'import { createPetRuntime } from "../runtime/pet-runtime";',
			error: "value → ../runtime/pet-runtime",
		},
		{
			name: "runtime reuses the suite DTO types",
			source: "src/runtime/pet-runtime-projection.ts",
			allowed: 'export type { PetActionRouteDiagnostic } from "../suite/pet-action-routes";',
			rejected: 'const routes = import("../suite/pet-action-routes");',
			error: "value → ../suite/pet-action-routes",
		},
		{
			name: "only the projection borrows suite route types",
			source: "src/runtime/pet-runtime.ts",
			allowed: 'import type { PetRuntimeProjection } from "./pet-runtime-projection";',
			rejected: 'import type { PetActionRouteDiagnostic } from "../suite/pet-action-routes";',
			error: "type → ../suite/pet-action-routes",
		},
		{
			name: "runtime can use preference divider limits through the compatibility module",
			source: "src/runtime/pet-feedback-target.ts",
			allowed: 'import { clampDividerPercent } from "../state/pet-preferences";',
			rejected: 'import type { PetPreferences } from "../state/pet-preferences-types";',
			error: "type → ../state/pet-preferences-types",
		},
		{
			name: "authoring shares specific console primitives",
			source: "src/action-authoring/action-workflow-workspace.ts",
			allowed: 'import { escapeHtml } from "../console/rendering";',
			rejected: 'import { mountPetConsoleApp } from "/src/pet-console-app.ts";',
			error: "value → /src/pet-console-app.ts",
		},
		{
			name: "authoring preview can use the projection compiler",
			source: "src/action-authoring/pet-action-workflow-preview.ts",
			allowed: 'import { createPetRuntimeProjection } from "/src/pet-app/../pet-app/runtime-projection.ts";',
			rejected: 'import { createMountedPetRuntime } from "../pet-app/runtime";',
			error: "value → ../pet-app/runtime",
		},
		{
			name: "the compatibility entry does not widen the preview exception",
			source: "src/action-authoring/pet-action-workflow-preview.ts",
			allowed: 'import { createPetRuntimeProjection } from "../pet-app/runtime-projection";',
			rejected: 'import { createPetRuntimeProjection } from "../pet-app";',
			error: "value → ../pet-app",
		},
		{
			name: "the preferences bootstrap can detect the host",
			source: "src/state/pet-preferences-bootstrap.ts",
			allowed: 'import { isTauriRuntime } from "/src/shell/runtime-environment.ts";',
			rejected: 'import "../shell/tauri-command-policy";',
			error: "value → ../shell/tauri-command-policy",
		},
		{
			name: "the suite opener can invoke the host command adapter",
			source: "src/suite/pet-suite-package-open.ts",
			allowed: 'import { invokeTauriCommand } from "../shell/tauri-command-policy.js";',
			rejected: 'export * from "../shell/runtime-environment";',
			error: "value → ../shell/runtime-environment",
		},
		{
			name: "suite model cannot use the opener's shell adapter",
			source: "src/suite/pet-suite-model.ts",
			allowed: 'import type { PetIdleMotionStyle } from "../runtime/pet-idle-motion-style";',
			rejected: 'const policy = import(`/src/shell/tauri-command-policy.ts`);',
			error: "value → /src/shell/tauri-command-policy.ts",
		},
		{
			name: "the suite opener's shell exception is for a value edge",
			source: "src/suite/pet-suite-package-open.ts",
			allowed: 'import { invokeTauriCommand } from "../shell/tauri-command-policy";',
			rejected: 'type Invoke = typeof import("../shell/tauri-command-policy").invokeTauriCommand;',
			error: "type → ../shell/tauri-command-policy",
		},
		{
			name: "the native preferences repository can listen to Tauri events",
			source: "src/state/pet-preferences-tauri-repository.ts",
			allowed: 'import { listen, type UnlistenFn } from "@tauri-apps/api/event";',
			rejected: 'const window = import("@tauri-apps/api/window");',
			error: "value → @tauri-apps/api/window",
		},
		{
			name: "the suite opener can use its dialog plugin",
			source: "src/suite/pet-suite-package-open.ts",
			allowed: 'import { open } from "@tauri-apps/plugin-dialog";',
			rejected: 'import { invoke } from "@tauri-apps/api/core";',
			error: "value → @tauri-apps/api/core",
		},
	])("enforces that $name", ({ source, allowed, rejected, error }) => {
		expect(findBoundaryViolations(collectDependencies(source, allowed))).toEqual([]);
		expect(findBoundaryViolations(collectDependencies(source, rejected))).toEqual([`${source}:1 ${error}`]);
	});

	it("keeps production imports within the recorded policy and removes unused exceptions", () => {
		const dependencies = sourceDependencies(productionSourceFiles());
		expect(findBoundaryViolations(dependencies)).toEqual([]);

		const restrictedEdges = new Set(dependencies.filter(isRestrictedDependency).map(edgeKey));
		expect([...allowedEdges].filter((edge) => !restrictedEdges.has(edge))).toEqual([]);
	});
});
