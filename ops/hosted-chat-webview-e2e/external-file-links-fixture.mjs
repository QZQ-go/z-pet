import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { externalFileLinks } from './conversation-fixture.mjs';

const exec = promisify(execFile);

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
  const { stdout } = await exec('osascript', ['-e', script, path], { timeout: 15_000 });
  return stdout.trim();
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
