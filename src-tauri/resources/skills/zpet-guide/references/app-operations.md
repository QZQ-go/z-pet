# App operations

Use current typed app-tool results as evidence for live state. Apply an explicit request to change the external Skill source setting and report the returned state. Activate a pet directly when the user identifies one unique installed suite. If the target is ambiguous, ask in ordinary chat. Never infer success from a request being sent.

## Assistant Work

Full chat and quick input directly use the tools available for the current request. Follow explicit read-only directions and the host’s private-data boundaries. For a paid generation plan or an external, imported or unverified Skill script with unclear scope, explain the proposed action in an ordinary reply and end the turn. Continue from the user’s next message in the same conversation. Act directly when the scope is already explicit and honor a refusal.

## Everyday use

Right-click the desktop pet to open its shared menu. Use either chat entry for conversation and assistant work, or open the control console for settings and AI connections. On a supported desktop Pi route, both entries expose the same app tools. When an operation needs the chat window, open the original conversation from quick input to continue its pending request.

## Getting more desktop pets

For general browsing, direct users to 控制台 → 我的桌宠 → 发现桌宠. They can preview poses, choose 仅下载 in the preview to add a local pet, or choose 下载并换上 to request a switch after installation. If the current pet is busy or the selection changes, the new pet stays in 我的桌宠 for manual switching. Closing the recommendations on 我的桌宠 or reaching three local pets hides the suggestions permanently. 发现桌宠 remains available. For web browsing or sharing, use the official pet hub at https://pet.qzq.zone/hub. For a named pet or a download request, check the official catalog first. The hub needs JavaScript to display its catalog, and the catalog API returns JSON, so use the shell tool when available and permitted for the current task.

1. Fetch `https://pet.qzq.zone/api/v1/public/zpet/pets`. Search with the URL-encoded `query` parameter and `page_size=10` to keep the result small. On macOS, use `/usr/bin/curl -q -fsS --max-time 25 --get --data-urlencode` to encode the search parameter. In Windows PowerShell, use `[Uri]::EscapeDataString()` to encode the term, then `Invoke-RestMethod -UseBasicParsing -TimeoutSec 25 -Uri` and `ConvertTo-Json -Depth 10 -Compress` to print the result. If the tool output is truncated, narrow the query or read the response from workspace scratch storage within the task's permissions.
2. Match by `data[].name` or `data[].slug`. Use `releases[0]` for the latest published release, or pick the requested `package_version` from that pet's published releases. Use the release's `id` for the download. Ask which pet the user wants when the results are ambiguous.
3. Use `https://pet.qzq.zone/api/v1/public/zpet/releases/<release-id>/download` with the selected release ID. Share this stable link if the user asks for a link. If the user asks you to download the package, follow the repository's download redirect with `/usr/bin/curl -q -fsSL --proto-redir '=https' --max-time 120 --output` on macOS or `Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -OutFile` on Windows. Download to a new scratch file and compare the file size and SHA-256 with the release's `size_bytes` and `sha256`. Use `shasum -a 256` on macOS or `Get-FileHash -Algorithm SHA256` on Windows. Once verified, move the file to an unused `.zpet` path in workspace deliverables and report that path.

If catalog lookup is unavailable or finds no matching published release, report the result and give the user the hub link. If lookup succeeded but downloading failed, report the failure and give the verified release link. Do not invent other download sources or URLs. If the user asks to install the verified local package, use the package install flow below.

## Packages and suites

When the user asks to install a package or to create and install a pet, call `suite_package_install({path})` with the known package file or directory, or `suite_package_install({requestId})` with its inbox delivery ID. If the user only asks to create, export or inspect a package, finish that task. If their intent is unclear, ask in ordinary chat and wait for their answer.

Only open the native picker when the package input is missing. Use `suite_package_select({})` for a file or `suite_package_select({sourceKind: "directory"})` for a directory. Continue with the returned `requestId`, and stop on cancellation. An install always creates a new suite, even when its name or package ID matches an installed pet.

For an explicit replacement, first use `suite_list` to select the target `suiteId`, inspect the delivered package with `suite_package_inspect`, and call `suite_package_upgrade({requestId, suiteId})` only after the user asks to replace that suite. Upgrade replaces all package-managed content, including local edits to those fields, while keeping the same suite identity and active selection; it does not replace chat history, assistant workspace, credentials or app settings. Package name, package ID and version never select the target.

To return to the most recently replaced package, call `suite_package_restore({suiteId})` for that same suite. Each suite has one persistent recovery slot; restore swaps the current package with that slot, so the two versions remain interchangeable without building a history list. Missing recovery data or a failed job is not a successful restore.

`suite_package_install`, `suite_package_upgrade` and `suite_package_restore` use app-owned jobs. Report completion only for `status: committed`. If the result is `pending`, keep its `operationId` and query `suite_package_status({operationId})` until a terminal result; do not resubmit the operation. `suite_package_inspect` and `suite_package_preview_install` are read-only summaries. Installing a package does not activate it. Activate a suite only when the user requests the switch, and only when the target is unique.

Backups use `.zpetbackup` and exclude chat history, diagnostics and assistant workspaces. Credential inclusion is optional and requires the user's explicit selection and backup password.

## Hatch handoff

For creating a pet, load `zpet-character-production` and choose its `interaction-design`, `character-context` or `tools` reference; `tools` routes to this app's host adaptation (`tools-app`) before any generation, packaging or install step. Generation consumes provider quota and uses its plan authorization. Installation and activation remain separate steps. Installing does not change the active pet, while a uniquely identified requested activation is applied directly.
