# Application dependency notices

The production frontend build writes `THIRD-PARTY-NOTICES.txt` here from
the modules contained in the generated frontend. Tauri packages this
directory as `licenses/dependencies/`.

Before a release, generate or verify `RUST-THIRD-PARTY-NOTICES.txt` from
the locked Cargo metadata for both supported production targets:

```sh
npm run release:rust-notices -- --write
npm run release:rust-notices -- --check
```

The generated text includes registry archive hashes, package license
expressions, and the full collected notice texts. `ops/release/rust-notices/`
contains versioned excerpts and supplementary license texts referenced by
upstream crates that do not provide the complete text in their archives.
Review these exceptions when updating the dependency lock or release features.

`NATIVE-NOTICES.txt` provides MPL source availability, CDLA root certificate
data and WebView2 Loader notices. Additional native binary inputs and Rust
toolchain texts are covered by `NATIVE-BINARY-NOTICES.txt`.
