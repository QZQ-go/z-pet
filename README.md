# z-pet

A Tauri desktop pet prototype built with Vanilla TypeScript.

## Requirements

- Node.js 20+
- Rust toolchain
- Tauri prerequisites for your platform

## Install

```bash
npm install
```

## Run the app

### Frontend-only preview

Use this when you only want to inspect the Vite page in a browser.

```bash
npm run dev
```

### Tauri desktop app

Use this for normal local development.

```bash
npm run tauri dev
```

## Debugging notes

- The current `tauri.conf.json` uses a **visible development window** (`transparent: false`, `decorations: true`) so the pet is easier to debug on macOS.
- Once the desktop pet behavior is stable, you can switch the window back to the transparent desktop-pet configuration.
- If the app window opens but the pet does not look right, first run `npm run dev` and verify the frontend in the browser before debugging the Tauri shell.

## Verification

```bash
npm test
npm run build
```

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
