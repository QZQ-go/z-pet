param(
  [Parameter(Mandatory)][ValidateSet('Inspect', 'Hide', 'Stop', 'Profile', 'CleanRegistry')][string]$Action,
  [string]$InstallDirectory,
  [string]$WebviewDirectory
)
$ErrorActionPreference = 'Stop'

# Keep this identity in sync with tauri.windows-ci.conf.json. Never touch the
# production application's registry keys, known folders or processes.
$ciIdentifier = 'com.qzq.zpet.ci'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\z-pet-ci'
$productKey = 'HKCU:\Software\qzq\z-pet-ci'
if ($Action -eq 'Profile') {
  @{
    directories = @(
      (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) $ciIdentifier),
      (Join-Path ([Environment]::GetFolderPath('ApplicationData')) $ciIdentifier)
    )
    registered = ((Test-Path -LiteralPath $uninstallKey) -or (Test-Path -LiteralPath $productKey))
    installed = (Test-Path -LiteralPath $uninstallKey)
  } | ConvertTo-Json -Compress
  exit 0
}
if ($Action -eq 'CleanRegistry') {
  # Called only after preflight proved both keys absent, and NSIS uninstallation.
  if (Test-Path -LiteralPath $uninstallKey) { throw 'NSIS did not remove its uninstall registration' }
  if (Test-Path -LiteralPath $productKey) { Remove-Item -LiteralPath $productKey -Recurse }
  exit 0
}

$installPrefix = [IO.Path]::GetFullPath($InstallDirectory).TrimEnd('\') + '\'
$webviewPath = [IO.Path]::GetFullPath($WebviewDirectory)
$owned = @(Get-CimInstance Win32_Process | Where-Object {
  ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($installPrefix, [StringComparison]::OrdinalIgnoreCase)) -or
  ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -and $_.CommandLine.Contains($webviewPath))
})
if ($Action -eq 'Stop') {
  foreach ($ownedProcess in $owned) {
    Stop-Process -Id $ownedProcess.ProcessId -Force -ErrorAction SilentlyContinue
  }
  exit 0
}

Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class CiWindows {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr extra);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr extra);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder title, int count);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int count);
  [DllImport("user32.dll", SetLastError = true)] static extern bool PostMessage(IntPtr hwnd, uint message, UIntPtr wparam, IntPtr lparam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  public static void HidePet(uint pid) {
    bool sent = false;
    EnumWindows((hwnd, extra) => {
      uint owner;
      GetWindowThreadProcessId(hwnd, out owner);
      var name = new StringBuilder(256);
      GetClassName(hwnd, name, name.Capacity);
      if (owner == pid && name.ToString() == "global_hotkey_app") {
        // Deliver Ctrl+Alt+P only to this app's native shortcut window. Raw
        // ShowWindow bypasses Tao's visibility cache; SendKeys affects other apps.
        // 0x90022 is checked against the locked Rust shortcut implementation by
        // single_instance::tests::windows_smoke_shortcut_id_matches_native_handler.
        sent = PostMessage(hwnd, 0x0312, (UIntPtr)0x90022, (IntPtr)0x500003);
      }
      return true;
    }, IntPtr.Zero);
    if (!sent) throw new InvalidOperationException("CI pet shortcut window was not found");
  }
  public static IntPtr[] PetWindows(uint pid) {
    var result = new List<IntPtr>();
    EnumWindows((hwnd, extra) => {
      uint owner;
      GetWindowThreadProcessId(hwnd, out owner);
      var title = new StringBuilder(256);
      GetWindowText(hwnd, title, title.Capacity);
      if (owner == pid && title.ToString() == "z-pet") result.Add(hwnd);
      return true;
    }, IntPtr.Zero);
    return result.ToArray();
  }
}
'@
$apps = @($owned | Where-Object { $_.Name -eq 'z-pet-ci.exe' })
if ($Action -eq 'Hide') {
  if ($apps.Count -ne 1) { throw 'Expected one installed CI pet before hiding' }
  [CiWindows]::HidePet($apps[0].ProcessId)
}
$windows = @(foreach ($appProcess in $apps) {
  foreach ($handle in [CiWindows]::PetWindows($appProcess.ProcessId)) {
    @{ pid = $appProcess.ProcessId; visible = [CiWindows]::IsWindowVisible($handle) }
  }
})
@{ pids = @($apps | ForEach-Object { $_.ProcessId }); windows = $windows; ownedCount = $owned.Count } | ConvertTo-Json -Compress -Depth 3
