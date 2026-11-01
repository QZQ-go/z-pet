// Low-sensitivity projection shared by the package tools (ZP-2026-0152 / 0158 E).
//
// `projectPackageSummary` reduces a parsed canonical bundle to the facts an
// expectation or a validation report may reasonably assert: identity, version,
// structural counts and presence. It never includes paths, byte content or
// persona text. Kept dependency-free (plain data in, plain data out) so both
// the dev entry and the standalone authoring bundle can ship it.

function count(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value).length;
  if (value === undefined || value === null) return 0;
  return 1;
}

export function projectPackageSummary(bundle) {
  const manifest = bundle.manifest;
  const suite = manifest.suite ?? {};
  const metadata = manifest.metadata ?? {};
  return {
    format: manifest.format,
    manifestVersion: manifest.version,
    id: metadata.id ?? null,
    name: metadata.name ?? null,
    author: metadata.author ?? null,
    version: metadata.version ?? null,
    descriptionPresent: Boolean(metadata.description),
    assetCount: count(manifest.assets),
    appearanceRefCount: count(suite.appearanceRefs),
    actionGroupCount: count(suite.actionGroups?.groups),
    routeCount: count(suite.actionRoutes?.routes),
    galleryCount: count(suite.galleryItems),
    personaPresent: Boolean(manifest.persona ?? suite.persona ?? suite.aiPersona),
    knowledgeSkillPresent: Boolean(manifest.knowledgeSkill ?? suite.knowledgeSkill),
    assetBytes: Object.values(manifest.assets ?? {}).reduce(
      (total, asset) => total + (Number.isFinite(asset?.size) ? asset.size : 0),
      0,
    ),
  };
}

export { count };
