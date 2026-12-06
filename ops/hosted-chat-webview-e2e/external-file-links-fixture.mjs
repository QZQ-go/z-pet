import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { externalFileLinks } from './conversation-fixture.mjs';

const exec = promisify(execFile);

async function runAppleScript(script, ...args) {
  const { stdout } = await exec('osascript', ['-e', script, ...args], { timeout: 15_000 });
  return stdout.trim();
}

export function createExternalFileLinksFixture(directory, profile) {
  const windows = process.platform === 'win32';
  const allowed = join(directory, `0199 外部文件 ${basename(directory)}.${windows ? 'png' : 'txt'}`);
  const denied = join(profile, 'data', 'settings', '0199 私有文件.txt');
  const petPackage = join(profile, 'workspace', externalFileLinks.petPackage);
  mkdirSync(dirname(denied), { recursive: true });
  mkdirSync(dirname(petPackage), { recursive: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4o6z8HwAFIwIiBNSSngAAAABJRU5ErkJggg==', 'base64');
  writeFileSync(allowed, windows ? png : 'External file opener fixture\n');
  writeFileSync(denied, 'Private file opener fixture\n');
  writeFileSync(petPackage, 'Pet package filename fixture\n');
  const link = (label, path) => `[${label}](${pathToFileURL(path).href})`;
  const observe = windows ? observeWindows : observeMac;
  return {
    prepareCleanup: windows ? undefined : () => prepareMacCleanup(directory),
    reply: [
      link(externalFileLinks.allowed, allowed),
      link(externalFileLinks.denied, denied),
      link(externalFileLinks.petPackage, petPackage),
    ].join('\n\n'),
    revealLabel: windows ? '在文件资源管理器中定位' : '在 Finder 中定位',
    observations: new Map([
      ['/observe-file-open', { id: 'external-file-open', check: () => observe('open', allowed) }],
      ['/observe-file-reveal', { id: 'external-file-reveal', check: () => observe('reveal', allowed) }],
      ['/observe-pet-package-reveal', { id: 'pet-package-reveal', check: () => observe('reveal', petPackage) }],
    ]),
  };
}

async function prepareMacCleanup(directory) {
  // Finder can reuse a window. Only close new windows still pointing into this run.
  const snapshot = await runAppleScript(`
    if application "Finder" is running then
      tell application "Finder" to get id of every Finder window
    end if
  `);
  const originalWindowIds = snapshot ? snapshot.split(', ') : [];
  const fixtureRoot = directory + '/';
  return async () => {
    const results = await Promise.allSettled([
      runAppleScript(`on run argv
        set fixtureRoot to item 1 of argv
        if application "TextEdit" is running then
          tell application "TextEdit"
            considering case
              repeat with openedDocument in (get every document)
                set documentPath to path of openedDocument
                if documentPath is not missing value and documentPath starts with fixtureRoot then
                  close openedDocument saving no
                end if
              end repeat
            end considering
          end tell
        end if
      end run`, fixtureRoot),
      runAppleScript(`on run argv
        set fixtureRoot to item 1 of argv
        set originalWindowIds to rest of argv
        if application "Finder" is running then
          tell application "Finder"
            repeat with windowId in (get id of every Finder window)
              if originalWindowIds does not contain (windowId as text) then
                set fixtureWindow to Finder window id windowId
                set windowFolder to missing value
                try
                  set windowFolder to POSIX path of (target of fixtureWindow as alias)
                on error number errorNumber
                  -- A window may close while being enumerated or show a virtual location.
                  if errorNumber is not in {-1728, -1700} then error number errorNumber
                end try
                considering case
                  if windowFolder is not missing value and windowFolder starts with fixtureRoot then close fixtureWindow
                end considering
              end if
            end repeat
          end tell
        end if
      end run`, fixtureRoot, ...originalWindowIds),
    ]);
    const failures = results.flatMap(result => result.status === 'rejected'
      ? [result.reason.stderr?.trim() || result.reason.message] : []);
    if (failures.length) throw new Error(failures.join('\n'));
  };
}

async function observeMac(action, path) {
  const observation = action === 'open' ? `
    if application "TextEdit" is running then
      tell application "TextEdit"
        if (path of every document) contains expectedPath then return "TextEdit"
      end tell
    end if` : `
    tell application "Finder"
      repeat with selectedItem in (get selection)
        if POSIX path of (selectedItem as alias) is expectedPath then return "Finder"
      end repeat
    end tell`;
  const script = `on run argv
  set expectedPath to item 1 of argv
  repeat 40 times
    ${observation}
    delay 0.25
  end repeat
  error "Fixture did not appear in the system app"
end run`;
  return runAppleScript(script, path);
}

async function observeWindows(action, path) {
  const observation = action === 'open' ? `
    $document = Get-Process | Where-Object { $_.MainWindowTitle.Contains($fixtureName) } | Select-Object -First 1
    if ($document) { $document.ProcessName; exit 0 }` : `
    foreach ($window in $shell.Windows()) {
      $selection = $window.Document.SelectedItems()
      for ($i = 0; $i -lt $selection.Count; $i++) {
        if ($selection.Item($i).Path -eq $fixturePath) { 'Explorer'; exit 0 }
      }
    }`;
  const script = `
    $ErrorActionPreference = 'Stop'
    $fixturePath = $env:ZPET_E2E_EXTERNAL_FILE
    $fixtureName = [IO.Path]::GetFileNameWithoutExtension($fixturePath)
    $shell = New-Object -ComObject Shell.Application
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
      ${observation}
      Start-Sleep -Milliseconds 250
    }
    throw 'Fixture did not appear in the system app'
  `;
  const command = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', command], {
    env: { ...process.env, ZPET_E2E_EXTERNAL_FILE: path }, timeout: 15_000,
  });
  return stdout.trim();
}
