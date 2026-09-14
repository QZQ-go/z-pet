# Pi Runtime Resources

`npm run build:pi` builds the locked Pi worker into `src-tauri/resources/pi/`.
`npm run build` also builds these resources; Tauri development builds prepare them
before starting Vite. Generated resources are ignored by Git. A fresh checkout
needs `npm ci`, including development dependencies, before building. Pi packages
are build inputs; the installed app executes their bundled code without npm or
`node_modules`.

Tauri maps this complete directory to `pi/` in its resource directory. On macOS
that is `z-pet.app/Contents/Resources/pi/`. Preserve the directory as a unit:

```text
pi/
  worker.mjs
  runtime-manifest.json
  THIRD-PARTY-NOTICES.txt
  licenses/
```

An additional `worker.mjs.LEGAL.txt` is included whenever esbuild extracts legal
comments. The current bundle only imports Node built-ins at runtime. The build
fails on unresolved package imports, bundler warnings, unlocked versions, missing
license texts, or runtime packages absent from the reviewed inventory. Source
maps, development fixtures, external source paths, and the Node executable are
not needed by the installed worker.

The application owns Node discovery and version validation. The supported range
is Node 22.19.0 or newer within major 22, or major 24. The user supplies Node; no
Node runtime is bundled. macOS is the supported host for this integration;
including resources in other build targets is not a compatibility claim.

## Manifest Contract

`runtime-manifest.json` has `schemaVersion: 1`, `protocolVersion: 3`,
`sdkVersion: "0.85.1"`, `entrypoint: "worker.mjs"`, `platform: "darwin"`, and
`node: { minVersion: "22.19.0", supportedMajors: [22, 24], bundled: false }`.

`packages` lists the dependency versions that contribute bytes to the bundle,
their npm integrity, metadata, source and complete license paths.
`vendoredComponents` records upstream embedded components without pretending
their independently unspecified versions are known. `files` maps each delivered
file, except the manifest itself, to its byte count and SHA-256. `build` records
the pinned esbuild version, lockfile hash, and hashes of contributing source
files. Paths in the source hash map describe build provenance; they are never
runtime lookup paths. There are no build timestamps or machine paths, so the
same lockfile and input bytes produce identical output.

`worker.mjs` communicates with its host using bounded JSONL over stdin/stdout.
Protocol v3 declares `fileTools` and `petFeedback` independently. File work uses
the existing three-call budget; `suggest_pet_action` has a separate one-call
budget and returns only a fixed accepted/rejected result. The native host owns
credentials, provider routing, cancellation, tool approval, filesystem access,
and final pet action dispatch. Bundling does not broaden worker, file-tool, or
pet-action permissions.

In development, `npm run dev:pet:pi -- --pi-pet-feedback` enables the Pi action
suggestion capability only for the macOS debug `pet-chat` owner. Combine it with
`--pi-file-tools` when work execution lifecycle feedback is also needed. The
flags do not enable generic provider-native action tools.

## Verification

```bash
npx vitest run ops/pi/build-runtime.test.mjs
```

The test builds into a temporary directory outside the checkout, runs the actual
worker and Pi/OpenAI SDK with a deterministic fetch fixture, checks chat and tool
round trips, verifies artifact hashes and licenses, and checks reproducibility.
The child receives an empty `NODE_PATH` and `NODE_OPTIONS` and a temporary HOME.
Only the user-selected Node executable is inherited; no provider credentials or
network requests are needed. Run Vitest with each supported Node version when
validating a release. Cold-start and peak RSS values are printed for the fixture
process; they are measurements, not network latency or model benchmarks.

See [third-party/README.md](./third-party/README.md) for license scope and gaps.

After building a macOS application, check the actual executable and copied
resources outside the checkout:

```bash
node ops/pi/check-installed-runtime.mjs --app /absolute/path/z-pet.app --node /absolute/path/node
```

Repeat `--node` to verify both supported major versions; optionally pass
`--unsupported-node` to exercise version rejection. The script uses an isolated
HOME, validates every resource hash, checks configuration and corrupt/missing
resources, and removes its temporary app copy. It invokes the installed
`--check-pi-runtime` command, which starts and reaps the real worker without
credentials, network calls, or tool permissions.
