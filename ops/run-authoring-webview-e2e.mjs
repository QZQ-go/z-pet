#!/usr/bin/env node
import { main } from './run-pi-images-webview-e2e.mjs';

main({ authoring: true }).catch((error) => {
  console.error(`[authoring-webview-e2e] ${error.message}`);
  process.exitCode = 1;
});
