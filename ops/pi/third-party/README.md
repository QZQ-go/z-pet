# Pi Third-Party License Sources

This inventory applies only to the generated Pi runtime resource directory.
It is not a license declaration for z-pet or an audit of the whole application.

`runtime-dependencies.json` is the reviewed version, license and archive-integrity allowlist for
packages that actually contribute to the worker resources. esbuild's output
contribution map determines the delivered package set. Entries are keyed by
`name@version`, so two locked versions of one package each need their own review.
The main worker's Pi 1.5.2 set contains
Pi AI, Agent Core, pi-schema and Pi Telemetry 1.5.2, OpenAI 7.19.0 and the
transitive packages listed in `runtime-dependencies.json`. TypeBox is no longer
a runtime dependency. Chord, ignore and yaml are not redistributed by this worker.
Provider packages not present in the worker are not redistributed by this
resource build. Dependencies may remain in development dependencies because they
are installed and transformed at build time; npm is not used after installation.

## Session worker (ZP-2026-0195.4)

`session-worker.mjs` is a separate entry for application-hosted chat turns and is
the only bundle that reaches `@earendil-works/pi-coding-agent` 1.5.2. It does so
through `ops/pi/pi-session-surface.mjs`, which re-exports two internal modules
of the pinned package (`dist/core/session-manager.js` and
`dist/core/messages.js`) instead of its public root. The root would contribute
about 8.5 MB and 28 further packages, including the coding agent's TUI, MCP and
Codemode implementations that z-pet does not load. The narrow surface adds seven
delivered packages:

| Package | Version | License | Reached through |
| --- | --- | --- | --- |
| `@earendil-works/pi-coding-agent` | 1.5.2 | MIT | the session store and its `config` / `paths` / `text` helpers |
| `cross-spawn` | 7.0.6 | MIT | `pi-coding-agent`'s `utils/child-process.js`, imported by `config.js` |
| `isexe`, `which` | 2.0.0, 2.0.2 | ISC | `cross-spawn` |
| `path-key`, `shebang-command`, `shebang-regex` | 3.1.1, 2.0.0, 3.0.0 | MIT | `cross-spawn` |

The internal module paths are not a supported upstream interface. They are held
in place by the exact SDK pin, by the per-file hashes in the manifest's
`build.sourceSha256`, and by a distribution test that fails if the set of
`pi-coding-agent` files in the bundle changes. Treat an SDK upgrade as a reason
to re-evaluate this surface rather than a routine bump.

`npm audit` reports advisories for two of these packages as of 2026-12-04:
`cross-spawn` 7.0.0–7.0.6 (command and argument injection when spawning Windows
batch files) and, through the public root only, `minimatch` 11.0.3 (quadratic
compile time for long patterns); the latter is not delivered by the narrow
surface. z-pet never calls the `cross-spawn` code path: the session worker opens
a session file and runs model and host-tool turns, and does not start processes
through Pi. The code is nevertheless shipped, so this stays a release-review
item and is not resolved here. The pre-existing `ws` 8.21.0 advisory is
unchanged by this work.

The Pi 1.5.2 npm packages omit their license files. `pi-1.5.2.LICENSE` preserves
the full MIT text and Mario Zechner copyright notice from the
[official v1.5.2 license](https://github.com/earendil-works/pi/blob/v1.5.2/LICENSE),
retrieved from the official repository and verified against the bundled Pi
packages. Its SHA-256 is
`0457f5bcec3b3b211605dfb5d1a49042fd638f3686a410fe099c24a25af13c48`.
Pi AI, Agent Core, pi-schema and Pi Telemetry metadata records declare MIT and
point to that repository. Each generated Pi package entry receives a separate
copy of the full text.

Other license files are copied verbatim from the installed, locked packages.
The collector includes nested LICENSE, COPYING and NOTICE files, not only
package-root licenses. OpenAI 7.19.0 embeds
[neoqs / qs](https://github.com/openai/openai-node/tree/v7.19.0/src/internal/qs)
under BSD-3-Clause; its separate license and origin README are retained.
OpenAI's [partial-json-parser README](https://github.com/openai/openai-node/blob/v7.19.0/src/_vendor/partial-json-parser/README.md)
now identifies its modified copy as partial-json 0.1.7, records upstream commit
`b65f82c541f5dd7dc17e0764db78fca6a8d2a159` and the published tarball SHA-256,
and ships the original MIT notice in its own nested LICENSE. That full notice
and attribution README are retained; its license bytes match the separately
delivered partial-json 0.1.7 LICENSE. The neoqs / qs copy still declares no
independent version; the containing OpenAI version and exact contributing source
hashes provide its reproducible identity. OpenAI's ISC zod-to-json-schema license is copied
conservatively even though those modules contribute no code to this worker.

Each delivered npm archive is pinned by its exact registry URL and SHA-512
integrity in `package-lock.json`; the reviewed integrity values are repeated in
the allowlist and enforced at build time. The build manifest records hashes of
every contributing source and delivered license file. This audit covers
delivered runtime packages, not every package installed for development.

The generated `THIRD-PARTY-NOTICES.txt` points to complete texts in `licenses/`.
The bundle banner records the combination/transformation by esbuild, and its
legal-comment output is retained if present. Neither this README nor the notice
index substitutes for complete license and copyright files.

macOS and Windows artifacts redistribute the Node version pinned in `../node-runtime.lock.json`
as the `zpet-node` / `zpet-node.exe` sidecar. Official archive SHA-256 is checked before extraction;
the entire upstream LICENSE (including embedded dependency notices) is delivered
as `licenses/node@<version>/LICENSE` and indexed by the runtime manifest and
THIRD-PARTY-NOTICES. npm and header files are not redistributed. The esbuild
executable remains a build tool and is absent from the artifact.

The current Pi resource license inventory has no missing full license text.
Release decisions remain outside its scope: the maintainer confirms z-pet's own
license and code, artwork, font and sound boundaries. Other frontend/native
dependencies require their own application inventory. This work does not select a project license or authorize a public
release.
