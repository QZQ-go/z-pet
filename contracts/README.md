# Shared Boundary Contracts

These versioned fixtures define the common subset implemented by the WebView,
native Rust broker, Node worker, and the standalone z-pet-tool authoring CLI.
They do not add runtime dependencies on the external toolchain.

- `hatch-interaction-profile.v2.json`: interaction vocabulary, Unicode scalar
  value length budget, whitespace set, conflict rules, and sensitive fragments.
- `hatch-interaction-parity.v2.json`: accepted normalized profiles and rejected
  inputs. `repeatRelationship` expands a short text/count recipe; an
  `expectedRepeat` case expects the expanded profile unchanged.
- `skill-frontmatter-parity.v1.json`: the flat top-level scalar Skill metadata
  subset shared by TypeScript and Rust. `repeatDescription` expands a scalar
  length boundary without storing a large repeated document.
- `authoring-readiness.v4.json`: the staged authoring readiness contract
  (ZP-2026-0158 A/B/C, v4 with the pinned v2 assembler) — phase order, status
  vocabulary, per-phase fields, a canonical result example and rejected results.
  v4 reports the verified `zpet-v2-assembler` component and its version;
  v3 makes `runtime-managed-python` a producible `ready` backed by the delivered
  runtime manifest and its version fact; v2 made `image-input` route-aware
  (`ready` follows the Pi transport switch). The Node worker imports the
  vocabulary; Rust and TypeScript tests pin against the same fixture. This is an
  app-layer contract and is not copied into the z-pet-tool Python wheel.
  `authoring-readiness.v1.json`, `.v2.json`, and `.v3.json` stay as frozen
  history.
- `tauri-command-policy.v1.json`: exact application command inventory, caller
  windows, domain access/path boundaries, dispatch-guarded AppHandle exceptions,
  and the Rust/TypeScript structured error fields. Unknown commands fail closed.

Interaction text rejects C0/C1 controls before whitespace normalization. Valid
Unicode whitespace collapses to one ASCII space and empty relationship text is
omitted. A profile must retain at least one decision. Skill metadata preserves
whitespace inside paired quotes; field budgets use Unicode scalar values and
permit tab but reject the other C0/C1 controls.

The Node worker imports the JSON vocabulary so bundling embeds it. Rust uses
`include_str!`; TypeScript imports the same file. The Python package keeps byte-
identical copies under `bgremove/contracts/`, included in its wheel. Contract
changes must update that independent repository and pass its frozen matrix as
well as the TS/Node/Rust matrix tests. Change the version for intentional
contract changes; do not relax expected results to hide language divergence.
v2 makes `freeActivity` an optional list of declared action-group IDs. Omission
means the plan's free-activity groups, while an explicit empty list is a valid
empty pool.
