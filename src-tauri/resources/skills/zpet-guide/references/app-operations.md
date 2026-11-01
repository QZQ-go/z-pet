# App operations

Use current typed app-tool results as evidence for live state. Settings changes and pet activation still need the host's confirmation; package installation does not, because the app validates and installs it directly. Never infer success from a request being sent.

## Everyday use

Right-click the desktop pet to open its shared menu. Use the chat entry for conversation and assistant work, or open the control console for settings and AI connections. The full pet chat window on a supported Pi route exposes app tools, including turns that carry image attachments or use the view_image/analyze_image tools; quick input, browser previews and offline demos may not.

## Packages and suites

Use the console's import file/directory path or the chat sequence `suite_package_select`, then `suite_package_install`; `suite_package_inspect` and `suite_package_preview_install` are optional read-only summaries. Installation creates a new suite without a final confirmation and does not switch the active pet. Treat `committed` as installed and `pending` as accepted-but-still-running, keeping its `operationId`. `suite_activate` is a separate explicit confirmation.

Backups use `.zpetbackup` and exclude chat history, diagnostics and assistant workspaces. Credential inclusion is optional and requires the user's explicit selection and backup password.

## Hatch handoff

For creating a pet, load `zpet-character-production` and choose its `interaction-design`, `character-context` or `tools` reference; `tools` routes to this app's host adaptation (`tools-app`) before any generation, packaging or install step. Generation consumes provider quota; installation and activation remain separate steps, and only installation runs without a confirmation.
