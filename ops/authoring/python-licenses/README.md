# Managed Python license sources

The pinned Python Build Standalone `install_only` archives omit the top-level
`python/licenses/` directory and `PYTHON.json` distributed in the full builds.
`20261026/` preserves the referenced upstream license texts. The runtime builder
uses the release and per-target file lists in [the Python lock](../python-runtime.lock.json)
to copy these files to `authoring/python/licenses/python-build-standalone/` and
index them in `python-runtime.json`. It also preserves the license files already
in the installed Python tree and Pillow's wheel.

The macOS Apple Silicon full archive is
`cpython-3.12.16+20261026-aarch64-apple-darwin-pgo+lto-full.tar.zst`
with SHA-256 `016758f4881e5f71d63eddfbcdd53f25c5a9152435a863e4dc0770758eae32c3`.
The Windows x64 full archive is
`cpython-3.12.16+20261026-x86_64-pc-windows-msvc-pgo-full.tar.zst`
with SHA-256 `37b4eb2818fee605fefa75ed156c4f2e1aaeaebaf662f9b30177c842ee16c48f`.
Both archives provide identical license text after normalizing Windows line
endings. The macOS lock list comes from `license_path` and extension
`license_paths` in the corresponding `python/PYTHON.json`. The Windows list also
includes the zlib notice for `DLLs/zlib1.dll` in the locked install-only archive.
[Python Build Standalone release 20261026](https://github.com/astral-sh/python-build-standalone/releases/tag/20261026)

When updating Python, verify the full archives that correspond to the new
install-only inputs and compare their metadata and shipped binaries before
updating the notice lists.

## Windows Visual C++ runtime

The locked Windows archive contains two Microsoft VC143 runtime DLLs at
version 14.44.35211.0. The files in the 0.3.0 installer match the locked
archive and the x64 `Microsoft.VC143.CRT` files under Visual Studio 2022's
`VC/Redist` directory byte for byte. Both DLLs have valid Microsoft
Authenticode signatures.

| File | SHA-256 |
| --- | --- |
| `vcruntime140.dll` | `d5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066` |
| `vcruntime140_1.dll` | `1f2d41c4aa5db0bc33ebf7b66d72943a817d7ce6cbe880502a9403823633093f` |

These files use Microsoft's redistribution terms. Visual Studio Community
2022 section 1(a) covers individuals developing their own applications.
Section 4 permits distributing unmodified REDIST code under the applicable
Visual Studio license. It also requires significant application functionality,
preservation of relevant notices, and agreement by external end users and
distributors to terms at least as protective of the code as Microsoft's
agreement.
[Visual Studio Community 2022 terms](https://visualstudio.microsoft.com/license-terms/vs2022-ga-community/) ·
[Microsoft REDIST list](https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution#visual-c-runtime-files)

The Windows installer displays the Microsoft runtime terms before the first
install or update that includes these DLLs, even when the previous version
uses the updater's passive mode. It remembers agreement to this revision per
Windows user. A silent install that includes the DLLs requires an existing
agreement. If the terms change in a later runtime release, update both language
texts and change `VC_RUNTIME_TERMS_ID` in the installer template.

The bundled text contains the simplified Chinese and English EULAs
`Cpp_2015-2022_CHS.2052` and `Cpp_2015-2022_ENU.1033`. Both came from the
same official Microsoft x64 redistributable as the byte-identical DLLs.
The Microsoft executable's SHA-256 is
`cc0ff0eb1dc3f5188ae6300faef32bf5beeba4bdd6e8e445a9184072096b713b`.
[Bundled terms](../../../src-tauri/windows/dependency-notices/Microsoft-VC-Runtime-Terms.txt) ·
[Microsoft runtime terms](https://visualstudio.microsoft.com/license-terms/vs2022-cruntime/)
