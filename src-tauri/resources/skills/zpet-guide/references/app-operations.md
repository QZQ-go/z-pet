# App operations

Use current typed app-tool results as evidence for live state. Ask the host to confirm settings changes, package installation and activation; never infer success from a request being sent.

## Everyday use

Right-click the desktop pet to open its shared menu. Use the chat entry for conversation and assistant work, or open the control console for settings and AI connections. The full pet chat window on a supported plain-text Pi route exposes app tools; quick input, image requests, browser previews and offline demos may not.

## Packages and suites

Use the console's import file/directory path or the chat sequence `suite_package_select`, `suite_package_inspect`, `suite_package_preview_install`, then `suite_package_install`. Installation creates a new suite after a separate host confirmation and does not switch the active pet. `suite_activate` is a separate explicit confirmation.

Backups use `.zpetbackup` and exclude chat history, diagnostics and assistant workspaces. Credential inclusion is optional and requires the user's explicit selection and backup password.

## Hatch handoff

For creating a pet, load `hatch-pet` and choose its `interaction-design`, `character-context` or `generation-and-install` reference. Generation consumes provider quota; preview, installation and activation remain separate steps.
