# Pi Third-Party License Sources

This inventory applies only to the generated Pi runtime resource directory.
It is not a license declaration for z-pet or an audit of the whole application.

`runtime-dependencies.json` is the reviewed version and license allowlist for
packages that actually contribute to `worker.mjs`. esbuild's output contribution
map determines the delivered package set. The current set contains Pi AI,
Pi Agent Core, Pi Telemetry, Chord, OpenAI, partial-json, typebox, ignore, and yaml.
Provider packages not present in the worker are not redistributed by this
resource build. Dependencies may remain in development dependencies because they
are installed and transformed at build time; npm is not used after installation.

The Pi 0.85.1 npm packages omit their license files. `pi-0.85.1.LICENSE` preserves
the full MIT text and Mario Zechner copyright notice from the
[official v0.85.1 license](https://github.com/earendil-works/pi/blob/v0.85.1/LICENSE),
verified on 2026-09-14. Only the final newline is normalized. All four Pi package
metadata records point to that repository and declare MIT. Each generated Pi
package entry receives a separate copy of this full text.

Other license files are copied verbatim from the installed, locked packages.
The collector includes nested LICENSE, COPYING and NOTICE files, not only
package-root licenses. OpenAI 6.40.0 embeds
[neoqs / qs](https://github.com/openai/openai-node/tree/v6.40.0/src/internal/qs)
under BSD-3-Clause; its separate license and origin README are retained.
OpenAI's [partial-json-parser README](https://github.com/openai/openai-node/blob/v6.40.0/src/_vendor/partial-json-parser/README.md)
identifies it as a modified copy of partial-json. Its original MIT notice is
already delivered with partial-json 0.1.7, and the OpenAI attribution README is
retained as well. Those vendored copies do not declare independent versions;
their containing OpenAI version and exact contributing source hashes provide
the reproducible identity. OpenAI's ISC zod-to-json-schema license is copied
conservatively even though those modules contribute no code to this worker.

The generated `THIRD-PARTY-NOTICES.txt` points to complete texts in `licenses/`.
The bundle banner records the combination/transformation by esbuild, and its
legal-comment output is retained if present. Neither this README nor the notice
index substitutes for complete license and copyright files.

macOS artifacts redistribute the Node version pinned in `../node-runtime.lock.json`
as the `zpet-node` sidecar. Official archive SHA-256 is checked before extraction;
the entire upstream LICENSE (including embedded dependency notices) is delivered
as `licenses/node@<version>/LICENSE` and indexed by the runtime manifest and
THIRD-PARTY-NOTICES. npm and header files are not redistributed. The esbuild
executable remains a build tool and is absent from the artifact.

The current Pi resource license inventory has no missing full license text.
Remaining release decisions are outside its scope: the maintainer must choose
the license for z-pet's own code and confirm code, artwork, font and sound
boundaries. Other frontend/native dependencies require their own application
inventory. This work does not select a project license or authorize a public
release.
