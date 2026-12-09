# NSH native pet spike

This isolated Rust prototype uses NSH v0.9.0 and the repository's existing
Xiaoz idle and head-pat WebP assets. The asset links point to `src/assets/` so
the prototype does not keep another copy. Its bundle identifier is
`com.qzq.zpet.nsh.spike`, separate from the installed application.

## Build and launch

The spike crate pins NSH v0.9.0 in `Cargo.lock` and Rust 1.97.0 in
`rust-toolchain.toml`. On macOS, run:

```sh
tools/nsh-pet-spike/package-macos.sh --launch
```

This builds and ad-hoc signs the release app at
`local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app`, then launches it. The app
requires macOS 14 or newer and stores its isolated NSH data under
`~/Library/Application Support/com.qzq.zpet.nsh.spike/`.
Quit a running copy before rebuilding, since Launch Services reuses the
process for the same bundle identifier.

The spike is an accessory app without a Dock icon. Quit it in Activity
Monitor before rebuilding or removing prototype data. The build script stops
with an error while an older process is running because macOS would otherwise
reuse that process for the same bundle identifier. To remove build outputs,
remove
`local/qa/zp0207/nsh-release/`, this directory's `target/` and `.nsh/`, and
`~/Library/Application Support/com.qzq.zpet.nsh.spike/`.

## Current behavior

- A 392 × 512 point frameless, transparent, floating NSH Panel window.
- Xiaoz breathing moves up to 4 points and scales by 0.018 on a 4.8 second
  cycle. The ±1.6 degree sway repeats every 5.6 seconds.
- A 680 ms native Y-axis animation switches between the idle and head-pat
  assets. Breathing pauses during the flip and restarts from neutral on return
  to idle. Head feedback uses the upper half of the image, matching the
  current 50% divider.
- AppKit decodes and caches each WebP's alpha raster. The host view maps the
  pointer back through the current breathing transform and uses alpha 128 as
  its hit threshold. The panel updates `ignoresMouseEvents` from local and
  global pointer monitors and a 60 Hz main-run-loop timer.

The installed `.app` is ready for the remaining hands-on checks. Put an
independent app with clickable controls behind the pet, verify that a fully
transparent WebP gap passes clicks through, and verify that an opaque part of
the character triggers the flip. Repeat near silhouette edges while it
breathes and after the head-pat face settles. The local raster and coordinates
can also be reviewed by closing the spike from Activity Monitor, then
launching it from Finder or rerunning the script without `--launch`.
