# Pi Third-Party License Sources

This inventory applies only to the generated Pi runtime resource directory.
It is not a license declaration for z-pet or an audit of the whole application.

`runtime-dependencies.json` is the reviewed version, license and archive-integrity allowlist for
packages that actually contribute to the worker resources. esbuild's output
contribution map determines the delivered package set. The Pi 1.5.2 set contains
Pi AI, Agent Core, pi-schema and Pi Telemetry 1.5.2, OpenAI 7.19.0 and the
transitive packages listed in `runtime-dependencies.json`. TypeBox is no longer
a runtime dependency. Chord, ignore and yaml are not redistributed by this worker.
Provider packages not present in the worker are not redistributed by this
resource build. Dependencies may remain in development dependencies because they
are installed and transformed at build time; npm is not used after installation.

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
