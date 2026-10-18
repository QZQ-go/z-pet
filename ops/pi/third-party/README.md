# Pi Third-Party License Sources

This inventory applies only to the generated Pi runtime resource directory.
It is not a license declaration for z-pet or an audit of the whole application.

`runtime-dependencies.json` is the reviewed version, license and archive-integrity allowlist for
packages that actually contribute to `worker.mjs`. esbuild's output contribution
map determines the delivered package set. The Pi 1.3.0 set contains Pi AI 1.3.0,
Pi Agent Core 1.3.0, OpenAI 7.19.0, partial-json 0.1.7, and typebox 1.3.27.
Pi Telemetry 1.3.0 remains an installed dependency but contributes no output bytes;
it, Chord, ignore and yaml are not redistributed by this worker.
Provider packages not present in the worker are not redistributed by this
resource build. Dependencies may remain in development dependencies because they
are installed and transformed at build time; npm is not used after installation.

The Pi 1.3.0 npm packages omit their license files. `pi-1.3.0.LICENSE` preserves
the full MIT text and Mario Zechner copyright notice from the
[official v1.3.0 license](https://github.com/earendil-works/pi/blob/v1.3.0/LICENSE),
retrieved through the official GitHub contents API and verified on 2026-10-18.
All 1,069 bytes are preserved, including its absent final newline. The Git blob
SHA-1 is `b0a8e9b81083294360c69b4ec45d3d39a2b28197` and SHA-256 is
`0457f5bcec3b3b211605dfb5d1a49042fd638f3686a410fe099c24a25af13c48`.
Both delivered Pi package metadata records point to that repository and declare
MIT. Each generated Pi package entry receives a separate copy of this full text.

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

On 2026-10-18 all five delivered npm archives were downloaded from the exact
registry URLs in `package-lock.json`, verified against their SHA-512 integrity,
and every archive file was compared byte-for-byte with its installed copy. No mismatches
were found. The reviewed integrity values are recorded in the allowlist and
must match the lockfile at build time; installing a different archive requires
renewed review. The build manifest also records hashes of every contributing
source and delivered license file. This audit covers delivered runtime packages,
not every package installed for development.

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
