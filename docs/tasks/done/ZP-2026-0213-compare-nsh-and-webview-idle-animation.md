ID: ZP-2026-0213
Kind: research
Priority: P1
Title: Compare NSH and WebView idle animation under the same overlay
Owner: qzq
Created: 2026-12-17
Updated: 2026-12-17
Scope: macOS isolated release experiment
Source: ZP-2026-0212
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0212
Related: docs/tasks/doing/ZP-2026-0212-single-display-pet-overlay-spike.md

# Compare NSH and WebView idle animation under the same overlay

## Goal

Run the proposed same-machine comparison before choosing whether NSH is a viable
runtime direction for a desktop pet whose visual quality depends on continuous
motion. Compare a native NSH overlay with the release WebView overlay using the
same Xiaoz idle image, 320 × 440 point stage, 1920 × 956 point primary-display
work area, 2× scale, and motion policy where each path can match it.

## Arms

- NSH native overlay at 60 Hz.
- Release WebView overlay using WAAPI.
- Release WebView overlay using rAF at 60 Hz.
- Release WebView overlay using rAF at 30 Hz.

All runs use a separate identifier, application data and profile. The normal
installed app, daily profile, overlay defaults and credentials are outside the
experiment. The overlay experiment explicitly passes clicks through while
sampling. Build and run artifacts live under the ignored `local/qa/zp0213/`.

## Protocol

- Use the same M5 Pro, macOS session, primary display and 120 Hz display mode.
- Use optimized local release builds, not a Vite or Tauri debug process.
- Rotate arms over three rounds, sample 25 seconds per arm, and repeat only a
  perturbed sample. Keep the sampled window at the same work-area dimensions.
- Record the visible image-change cadence and interval distribution from a
  bounded ScreenCaptureKit crop. Record host/WebKit CPU time, wakeups, memory
  footprint, available device-utilization snapshots and whole-system load.
- Treat NSH host CPU energy as a CPU-side proxy. GPU and WindowServer costs are
  system-wide or separately scoped and cannot be attributed fully to one pet.
- Ask for a direct visual smoothness comparison as a separate subjective check.

## Acceptance

- Each arm is an isolated release build and reports the expected renderer,
  policy, asset, stage and viewport at sample start and end.
- All four arms can be launched and sampled for three non-perturbed
  rounds without changing daily app state.
- The native NSH actor appears at the same effective stage scale and placement
  as WebView, and both overlays leave the rest of the desktop interactive.
- The written result distinguishes measurement from perception and includes
  sample counts, conditions, limitations and a recommendation for the next
  implementation decision.

## Current handoff

Three 25-second resource rounds, a delivered-frame probe and the manual visual
and interaction review are complete. On 2026-12-17 the maintainer recorded both
reviews and deferred the long-term renderer direction; this task closes as a
comparison experiment with the results recorded below.

## Evidence collected

The release bundle was rebuilt after the overlay and rAF30 changes. The isolated
resource run completed three rounds for each arm on 2026-12-17. Each sample was
25 seconds on AC power with the primary display at 1920 × 956 logical points,
2× scale and 120 Hz. The actor stage was `[1532, 86, 320, 440]` in the sampled
window coordinates for every arm. The values below are medians across the three
rounds.

| Arm | Host plus WebKit CPU ms/s | Process wakeups/s | Process footprint | CPU energy proxy |
| --- | ---: | ---: | ---: | ---: |
| WAAPI | 102.3 | 228.6 | 138.0 MiB | 73.2 mW proxy |
| rAF 60 | 193.2 | 255.9 | 304.3 MiB | 145.4 mW proxy |
| rAF 30 | 181.4 | 248.8 | 308.9 MiB | 136.8 mW proxy |
| NSH native 60 | 14.9 | 180.2 | 87.3 MiB | 10.2 mW proxy |

The CPU energy column uses `proc_pid_rusage(RUSAGE_INFO_V6).ri_energy_nj` for
owned processes. It is a process CPU-energy proxy. It does not attribute GPU,
WindowServer or whole-machine energy to an arm. GPU and WindowServer readings
were collected as system-wide context and are not used as per-app conclusions.

A separate 10-second ScreenCaptureKit crop measured delivered display changes in
the 320 × 440 actor stage. The sparse-grid change rates were WAAPI 92.7/s,
rAF 60 39.6/s, rAF 30 28.8/s and NSH 60 60.1/s. The corresponding median pixel
change intervals were 8.6 ms, 24.9 ms, 33.5 ms and 16.7 ms. This probe ran
outside the resource run because capture and hashing would add equal but
nontrivial work to every process comparison.

The initial alignment check found a 20 point vertical difference caused by NSH
centering the full image while WebView applies its calibrated bottom anchor.
The NSH overlay was then calibrated to the same effective image placement. The
final static crop centroids differed by less than one point in the repeat check.

The objective result supports NSH as a strong performance candidate. It also
shows that the current WebView rAF path does not produce a stable 60 delivered
changes per second in this release overlay. For visual review, run
`zsh local/qa/zp0213/visual-review.sh`. It launches one arm at a time at the
matching top-right location. Press Return to rotate through WAAPI, rAF 60, rAF
30 and NSH, or enter a letter to jump directly. Click the character to test the
head-pat flip, and drag the body to check positioning. The script stops the
current arm before starting another and uses isolated profiles. Record the human
smoothness and interaction review here before choosing a long-term renderer.

### Subjective visual review (2026-12-17)

The maintainer ran the review script in a single session on the same machine and
display as the objective rounds, jumping between arms in the order D → A → B →
C → D, so every arm was seen at least once and NSH twice, with free interaction
between rotations. This is perception, not measurement.

Perceived smoothness ranking, best to worst:

1. B (rAF 60) and D (NSH 60) — both read as fluid.
2. C (rAF 30) — visibly steppy.
3. A (WAAPI) — the most janky of the four.

Reading perception against the delivered-frame probe:

- WAAPI delivered the highest change rate (92.7/s, median 8.6 ms) yet was
  perceived as the most janky. Perceived smoothness tracks interval regularity
  rather than raw cadence: irregular, bursty delivery reads as stutter even at
  a high rate.
- rAF 30 (28.8/s, median 33.5 ms) matched its perception as steppy.
- rAF 60 delivered only about 39.6/s (median 24.9 ms) but still read as smooth,
  suggesting a steady ~40 Hz delivery is already acceptable for idle breathing.
- NSH (60.1/s, median 16.7 ms, the steadiest) matched its perception as fluid.

NSH limitation from the same pass: per-frame motion is genuinely fluid, but the
transitions between actions are not as seamless as the WebView arms. This
transition-seamlessness gap is the main quality item if NSH becomes the runtime
direction.

Interaction review from the same pass: the head-pat flip and body drag follow
the same ranking as the visual smoothness. NSH (D) and rAF 60 (B) form the first
tier for interaction feel as well; the ordering below them matches the visual
ranking recorded above.

### Reading and next-step recommendation

Both evidence layers agree: NSH 60 is the strongest performance candidate
(lowest CPU and footprint, steadiest delivery, subjectively fluid), and the
WebView rAF path cannot hold 60 delivered changes per second in this release
overlay, while WAAPI's irregular delivery is perceived as the worst despite the
highest cadence. Recommendation: treat NSH as the candidate long-term renderer,
contingent on closing the transition-seamlessness gap (for example interpolation
or crossfade between action groups), and keep the WebView overlay as the release
path until that gap is closed.

On 2026-12-17 the maintainer reviewed this read and deferred the long-term
renderer direction; the choice is out of scope for this comparison experiment
and can be taken up in a future task together with the transition work if NSH
is pursued.
