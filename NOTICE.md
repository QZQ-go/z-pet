# z-pet Distribution Notices

Copyright (c) 2026 qzq

## Application code and documentation

z-pet application code and documentation are licensed under the MIT License.
The complete license text is distributed as `licenses/z-pet-MIT.txt`.

## Character artwork

The bundled z-pet character artwork matching `pet-*.webp`, including XiaoZ
(小Z) and QXiaoWu (Q小舞), is provided by qzq / z-pet under the Creative
Commons Attribution-NonCommercial-ShareAlike 4.0 International license
(CC BY-NC-SA 4.0).

The complete notice and license text is distributed as
`licenses/assets-CC-BY-NC-SA-4.0.txt`. The canonical license page is
<https://creativecommons.org/licenses/by-nc-sa/4.0/>.
The Windows installer sidebar derived from XiaoZ artwork follows the same terms.

## Windbell story artwork

The 28 WebP illustrations under `src/assets/story/windbell/` are provided by
qzq / z-pet under the Creative Commons
Attribution-NonCommercial-ShareAlike 4.0 International license
(CC BY-NC-SA 4.0). They were generated and edited for the Windbell story and
are covered by the complete text distributed as
`licenses/assets-CC-BY-NC-SA-4.0.txt`.

## Vendored authoring component

The files listed in `ops/authoring/zpet-tool-v2.lock.json` and copied under
`ops/authoring/vendor/zpet-tool-v2/` are maintained by qzq and licensed under
the MIT License. The complete license is bundled as
`licenses/zpet-tool-v2-MIT.txt`. The lock file records source commit
`524ff1a1d69c5abe884e50e8ff1a72c2ec7ef145` from `QZQ/z-pet-tool` and the
exact file hashes. The original unpushed 0.3.2 upstream commit
(`3504e2c093eb8d7bd9380a4bcc105cf8686ff711`) was lost locally on 2026-11-30;
upstream master was reconstructed byte-identical from these vendored copies,
so the pinned commit changed while every vendored file hash stayed the same.

## Windows installer

The repository's `src-tauri/windows/installer.nsi` adapts the Tauri CLI 2.10.1
installer template. Its upstream MIT text is kept beside the template and
distributed as `licenses/tauri-installer-MIT.txt`.
[Tauri upstream source](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.10.1/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi)

The Windows installer also includes NSIS 3.11 components and the
`nsis-tauri-utils` 0.5.3 plugin. Their license texts and corresponding source
locations are bundled under `licenses/windows-installer/`, with an index in
`licenses/windows-installer/THIRD-PARTY-NOTICES.txt`.

## Managed Python runtime

The app-managed Python runtime contains CPython 3.12.16 from
python-build-standalone and Pillow 13.0.0. The CPython and Pillow license
files shipped in those archives are retained in `authoring/python/` with
the runtime manifest. Pillow 13.0.0 declares MIT-CMU in its wheel metadata.
The corresponding full Python Build Standalone archives supply additional
upstream texts under `authoring/python/licenses/python-build-standalone/`.

The Windows Python runtime also includes Microsoft's `vcruntime140.dll` and
`vcruntime140_1.dll`. The terms for using those files are available offline in
`licenses/windows-installer/Microsoft-VC-Runtime-Terms.txt`. The installer
requests agreement before installing or updating the runtime for the first
time under those terms. Distribution of installers
containing the Microsoft files is subject to the applicable Microsoft terms.
[Microsoft redistribution documentation](https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution#visual-c-runtime-files)

## Historical starter artwork

The original `src/assets/tauri.svg`, `src/assets/typescript.svg`,
`src/assets/vite.svg`, and the first 16 platform icons under `src-tauri/icons/`
match the files supplied in the create-tauri-app scaffold. The current source
tree omits the three starter SVGs and uses the z-pet artwork introduced in
October 2026 for its platform icons. The original files remain in Git history.

- **Tauri.** The scaffold identifies its logo as CC BY-NC-ND and credits
  Daniel Thompson-Yvetot and Guillaume Chau. This notice covers the unchanged
  historical SVG and platform icon files. Redistribution of the logo must
  respect the license and Tauri trademark guidelines, which call for replacing
  the default icon before shipping an application. [Scaffold source and license](https://github.com/tauri-apps/create-tauri-app/blob/5813af8d642c061fc049742895b21b44c24654e6/README.md#licenses) · [Tauri trademark guidelines](https://v2.tauri.app/about/trademark/)
- **Vite.** The historical SVG matches the Vite 6.0.3 starter template copy,
  which falls under the template's CC0 1.0 terms. [Vite template license](https://github.com/vitejs/vite/blob/v6.0.3/packages/create-vite/LICENSE) · [Matching upstream SVG](https://github.com/vitejs/vite/blob/v6.0.3/packages/create-vite/template-vanilla-ts/public/vite.svg)
- **TypeScript.** The historical SVG matches the Tauri vanilla TypeScript
  template. Microsoft publishes separate guidance for its TypeScript logo,
  including restrictions on its use as an application brand. [Matching scaffold SVG](https://github.com/tauri-apps/create-tauri-app/blob/5813af8d642c061fc049742895b21b44c24654e6/templates/template-vanilla-ts/src/assets/typescript.svg) · [TypeScript branding guidance](https://www.typescriptlang.org/branding/)

## Application dependencies

The production frontend's dependency texts are collected in
`licenses/dependencies/THIRD-PARTY-NOTICES.txt`. The canonical authoring
validator's dependency texts are collected in
`authoring/components/THIRD-PARTY-NOTICES.txt`. The Rust dependency licenses
and copyright notices are collected in
`licenses/dependencies/RUST-THIRD-PARTY-NOTICES.txt`. The MPL dependency source
archive links, CDLA terms for certificate data and Microsoft WebView2 Loader
notices are documented in `licenses/dependencies/NATIVE-NOTICES.txt`. The
Rust toolchain and statically bundled native components are documented in
`licenses/dependencies/NATIVE-BINARY-NOTICES.txt`.
[Dependency audit](docs/material/reports/application-dependency-license-audit-2026-11-30.md)

## Documentation and application graphics

Character artwork in documentation images retains its applicable terms.
Project artwork has the scope stated in `src/assets/LICENSE.md`. Third-party
characters and marks in product screenshots retain their respective rights.

User-installed `.zpet` suites and their assets are not covered by this notice;
their own package metadata and license terms apply.

## Bundled Pi and Node runtime

The bundled Pi worker and private Node runtime retain their upstream licenses.
Their reviewed component inventory, copyright notices, and complete license
texts are distributed under `pi/THIRD-PARTY-NOTICES.txt` and `pi/licenses/`.

Other third-party components and trademarks retain their respective upstream
terms. This notice does not relicense them.
