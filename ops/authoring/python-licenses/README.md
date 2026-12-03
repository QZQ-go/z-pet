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
updating the notice lists. The Windows archive also contains the Microsoft
runtime DLLs `vcruntime140.dll` and `vcruntime140_1.dll`. Their redistribution
terms are separate from the licenses in this directory.
[Microsoft Visual C++ redistribution terms](https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files)
