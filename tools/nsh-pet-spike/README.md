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
  assets by turning the two fixed faces in opposing directions. Breathing
  settles toward neutral as the flip starts, pauses while head feedback is
  visible, and resumes from neutral on return to idle. Each handoff captures
  the live NSH animated values before settling. Alpha hit testing samples the
  same periodic keyframes and handoff timeline as drawing. The head-pat face
  uses the production happy-sway preset's horizontal movement and tilt on a
  1.8-second cycle. The spike omits the animated reveal mask. By default the
  feedback face stays visible until a second head tap so both faces can be
  used to test dragging and click-through.
- `ZPET_NSH_FEEDBACK_DURATION_MS=3500` optionally returns to idle after the
  given number of milliseconds, bounded to 1–60 seconds. Without this variable,
  the interactive two-tap behavior is unchanged.

- AppKit decodes and caches each WebP's alpha raster. The host view maps the
  pointer back through the current breathing or happy-sway transform and uses
  alpha 128 as its hit threshold. The panel updates `ignoresMouseEvents` from
  local and global pointer monitors and a 60 Hz main-run-loop timer. NSH's
  view-level window drag region is enabled. AppKit detects a short, opaque head
  tap independently of NSH's drag-target replay so a moving hit-test layer
  cannot eat the click.

## Reproducible handoff traces

Run the isolated overlay binary directly. Do not set
`ZPET_IDLE_BREATHING_SAMPLE_MS` during interaction traces because sampling
forces whole-window click-through.

```sh
ZPET_NSH_OVERLAY=1 ZPET_NSH_ACTION_TRACE=manual \
  "local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app/Contents/MacOS/nsh-pet-spike"
```

`ZPET_NSH_ACTION_TRACE` enables `ZPET_NSH_ACTION_TRACE` JSON lines on stdout
and selects an injected sequence over the NSH host event path. `ZPET_NSH_TRACE_DELAY_MS`
(0–30 seconds, default 2400) delays the first injection to choose an idle phase.

| Mode | Injected sequence |
| --- | --- |
| `observe` | None. Trace lines only, so real pointer interactions can be recorded. |
| `hold` | One head tap; the feedback face stays visible. |
| `manual` | One head tap, then a return tap `ZPET_NSH_TRACE_RETURN_AFTER_MS` (0–10 seconds, default 490) after the flip lands. |
| `auto` | One head tap, then expiry after `ZPET_NSH_FEEDBACK_DURATION_MS` (default 2000 in this mode). |
| `working` | Working entrance as a once action, an idempotent resubmit mid-flip, waits for once completion, then returns to idle. |
| `interrupt` | Head tap, A → B replacement to working mid-flip, another same-target resubmit, a cancel to idle mid-flip, and an idempotent idle resubmit. |

```sh
ZPET_NSH_OVERLAY=1 ZPET_NSH_ACTION_TRACE=interrupt \
  "local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app/Contents/MacOS/nsh-pet-spike"
```

Set a trace value only for replay or recording; ordinary launches do not
inject events and stay silent. The four sequences that end in `idle-restored`
(`manual`, `auto`, `working`, `interrupt`) can be replayed headlessly against
the packaged release binary and checked for event order, visible image
identity, input enabled only outside flip samples, and a full idle breathing
recovery:

```sh
python3 tools/nsh-pet-spike/check-handoff.py
```

Quit any running spike first; the script refuses to start while one is alive
and writes per-mode logs to `local/qa/zp0214/`.
The installed `.app` covers the hands-on checks recorded in ZP-2026-0207. Put an
independent app with clickable controls behind the pet, verify that a fully
transparent WebP gap passes clicks through, and verify that an opaque part of
the character triggers the flip. Drag the pet by its opaque body and confirm
the window moves without triggering a flip, then tap the head to confirm the
flip still works. Repeat near silhouette edges while it breathes, after the
head-pat face settles, and after moving the window. Confirm breathing eases
back in after the return flip. The local raster and coordinates can also be
reviewed by closing the spike from Activity Monitor, then launching it from
Finder or rerunning the script without `--launch`.

## Single-display overlay comparison

To run the 320 × 440 NSH subject inside the main display's transparent visible
work-area panel, execute the binary directly so experiment variables reach it:

\`\`\`sh
ZPET_NSH_OVERLAY=1 "local/qa/zp0207/nsh-release/Z-Pet NSH Spike.app/Contents/MacOS/nsh-pet-spike"
\`\`\`

The subject is horizontally centered with a 36-point bottom inset, matching
the WebView overlay's default position. On a 1920 × 956 logical work area it
starts at \`(800, 480)\`. Dragging moves the 320 × 440 subject view while the
outer panel stays fixed. The usual 392 × 512 small window remains available
with \`ZPET_NSH_OVERLAY=1 ZPET_NSH_OVERLAY_WINDOW_MODE=small-window\`.

For automated sampling, set \`ZPET_IDLE_BREATHING_SAMPLE_MS\` as documented
below. The overlay then forces whole-window mouse pass-through so sampling
cannot intercept desktop input. Sample lines include the outer work-area
\`viewport\`, inner top-left \`stage\` rectangle, actual DPR, and pass-through
state.

## Sampling

`ZPET_IDLE_BREATHING_MODE=nsh-static` holds the neutral pose without starting
the idle animation. Any other value, or leaving it unset, keeps breathing. A
trailing `-nohit` is ignored by this decision: it only switches off the hit
poll of the Tauri host (`src-tauri/src/platform/nsh_pet_surface.rs`).
With `ZPET_IDLE_BREATHING_SAMPLE_MS` set to 1000–300000, the spike prints one
`ZPET_IDLE_BREATHING {json}` line on stdout 4 s after the idle motion begins
and another after that interval. This is the line protocol of the WebView
experiment, so `ops/sample-mac-idle-breathing.py --nsh-app <bundle>` samples
both. No other copy of the spike may be running: Launch Services would reuse
it, and the sampler refuses to start.
