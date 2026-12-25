# Installs the real installer the way its owner does, by starting it and doing nothing else, then uses the installed
# app, installs over it and removes it. For throwaway computers only:
#   pwsh scripts/packages/try-windows.ps1 <installer.exe> <folder for results> [-Full] [-NoRealKeys]
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Out, [switch]$Full, [switch]$NoRealKeys)
$ErrorActionPreference = 'Stop'
$null = New-Item -ItemType Directory -Force $Out
$Out = (Resolve-Path $Out).Path; $Installer = (Resolve-Path $Installer).Path
$failed = 0; $lines = @()
function Say($text) { $script:lines += $text; Write-Output $text; Set-Content "$Out/package.txt" $script:lines }
function Check($name, [scriptblock]$work) {
  try { $note = & $work; Say ("PASS  $name" + $(if ($note) { " · $note" })) } catch { Say "FAIL  $name · $($_.Exception.Message)"; $script:failed++ }
}
function Shot($name) {
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    [System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $bmp.Save("$Out/$name.png")
  } catch { Write-Output "no screenshot $name : $($_.Exception.Message)" }
}
$os = Get-CimInstance Win32_OperatingSystem
Say "$($os.Caption) $($os.Version) · $env:PROCESSOR_ARCHITECTURE"
Say "$(Split-Path -Leaf $Installer) · $([math]::Round((Get-Item $Installer).Length / 1MB, 1)) MB · SHA-256 $((Get-FileHash $Installer).Hash.ToLower())"
Say "Signature: $((Get-AuthenticodeSignature $Installer).Status)"

$programs = [Environment]::GetFolderPath('Programs'); $desktop = [Environment]::GetFolderPath('Desktop')
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
function Entry { Get-ItemProperty $key -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Planaria*' } }
function Running { Get-Process Planaria -ErrorAction SilentlyContinue }
function CloseApp {
  Running | Where-Object MainWindowHandle -ne 0 | ForEach-Object { $null = $_.CloseMainWindow() }
  for ($i = 0; $i -lt 60 -and (Running); $i++) { Start-Sleep -Milliseconds 500 }
  if (Running) { Running | Stop-Process -Force; throw 'The app did not close by its window button' }
}
function Install($name) {
  $process = Start-Process $Installer -PassThru
  if (-not $process.WaitForExit(300000)) { Shot "$name-stuck"; throw 'The installer did not finish in 5 minutes' }
  if ($process.ExitCode -ne 0) { throw "The installer ended with $($process.ExitCode)" }
  for ($i = 0; $i -lt 120 -and -not (Running | Where-Object MainWindowHandle -ne 0); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Running | Where-Object MainWindowHandle -ne 0)) { Shot "$name-no-window"; throw 'No window opened after the installation' }
  Start-Sleep 6; Shot $name
}

Check 'Start the installer: no questions, no administrator, and the app opens by itself' { Install 'after-install' }
$exe = (Running | Select-Object -First 1).Path
if (-not $exe) { $exe = Join-Path (Entry).InstallLocation 'Planaria.exe' }
Check 'It is in the person''s own folder, the Start menu, on the desktop and in Settings, Apps' {
  if (-not $exe.StartsWith($env:LOCALAPPDATA)) { throw "Installed at $exe" }
  foreach ($link in "$programs\Planaria.lnk", "$desktop\Planaria.lnk") { if (-not (Test-Path $link)) { throw "Missing $link" } }
  $entry = @(Entry); if ($entry.Count -ne 1) { throw "$($entry.Count) entries in Settings" }
  "version $($entry[0].DisplayVersion), publisher $($entry[0].Publisher)"
}
Check 'The window closes and nothing stays behind' { CloseApp }
$data = Join-Path $env:APPDATA 'Planaria'

$walk = @('scripts/installed-walk.mjs', "$Out/installed", $exe, '--without-git')
if (Get-Command gh -ErrorAction SilentlyContinue) { $walk += '--accounts' }
if ($NoRealKeys) { $walk += '--no-real-keys' }
node @walk; if ($LASTEXITCODE) { $failed++ }
if ($Full) { node scripts/walkthrough.mjs "$Out/walkthrough" $exe; if ($LASTEXITCODE) { $failed++ } }

Check 'Install over the installed app: still one app, and the owner''s data is kept' {
  Set-Content "$data\kept.txt" 'mine'
  Install 'after-update'; CloseApp
  if (@(Entry).Count -ne 1) { throw 'Two entries in Settings' }
  if (-not (Test-Path "$data\kept.txt")) { throw 'The data is gone' }
}
Check 'Uninstall: the program, its shortcuts and its entry are gone, the owner''s data stays' {
  $line = (Entry).QuietUninstallString
  $file, $rest = [regex]::Match($line, '^"([^"]+)"\s*(.*)$').Groups[1, 2].Value
  $null = (Start-Process $file -ArgumentList $rest -PassThru).WaitForExit(120000)
  for ($i = 0; $i -lt 120 -and ((Test-Path $exe) -or (Test-Path "$programs\Planaria.lnk") -or (Entry)); $i++) { Start-Sleep -Milliseconds 500 }
  if (Test-Path $exe) { throw "$exe is still there" }
  foreach ($link in "$programs\Planaria.lnk", "$desktop\Planaria.lnk") { if (Test-Path $link) { throw "$link is still there" } }
  if (Entry) { throw 'Settings still lists it' }
  if (-not (Test-Path "$data\kept.txt")) { throw 'The data is gone' }
}

# What a person sees who downloaded the unsigned file with a browser. Only a picture: this machine may show nothing.
Set-Content -Path $Installer -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3`r`nHostUrl=https://planaria.dev/"
explorer.exe $Installer; Start-Sleep 20; Shot 'downloaded-from-the-internet'
Say "After a double click on the downloaded file: $((Get-Process | Where-Object { $_.ProcessName -match 'smartscreen|Planaria' } | Select-Object -Expand ProcessName -Unique) -join ', ')"
exit [math]::Min($failed, 1)
