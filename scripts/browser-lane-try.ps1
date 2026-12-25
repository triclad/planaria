# Try a Planaria browser lane by hand on Windows (PowerShell 7, `pwsh`), without the app.
#   pwsh scripts/browser-lane-try.ps1 <lane-name>
# Same as scripts/browser-lane-try.sh on a Mac: starts (or reuses) a Chrome with its own data folder for this
# lane, sets its downloads to %USERPROFILE%\Planaria\<lane-name>\downloads, writes the Claude Code MCP config
# and prints the commands that bind Claude Code and Codex to exactly this Chrome.
param([Parameter(Mandatory = $true)][string]$Name)
$ErrorActionPreference = 'Stop'

$chrome = $env:PLANARIA_CHROME
if (-not $chrome) {
  $chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $chrome) { throw 'Chrome not found; set PLANARIA_CHROME to chrome.exe' }

$root = Join-Path $env:APPDATA "Planaria\browser-lanes\$Name"
$dir = Join-Path $root 'chrome-data'
$product = Join-Path $env:USERPROFILE "Planaria\$Name"
foreach ($d in @($dir, "$product\store-assets\screenshots", "$product\builds", "$product\downloads")) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
$repo = Split-Path -Parent $PSScriptRoot
$filesServer = Join-Path $repo 'src\main\browser\files-server-main.ts'
$activePort = Join-Path $dir 'DevToolsActivePort'

function Test-Lane {
  if (-not (Test-Path $activePort)) { return $false }
  $lines = Get-Content $activePort
  try {
    $v = Invoke-RestMethod -TimeoutSec 2 "http://127.0.0.1:$($lines[0])/json/version"
    return $v.webSocketDebuggerUrl.EndsWith($lines[1].Trim())
  } catch { return $false }
}

if (Test-Lane) {
  Write-Output "Reusing this lane's Chrome."
} else {
  Remove-Item -Force -ErrorAction SilentlyContinue $activePort
  # Chrome's own download folder for this lane, without "ask where to save".
  $prefsFile = Join-Path $dir 'Default\Preferences'
  New-Item -ItemType Directory -Force -Path (Split-Path $prefsFile) | Out-Null
  $prefs = if (Test-Path $prefsFile) { Get-Content -Raw $prefsFile | ConvertFrom-Json -AsHashtable } else { @{} }
  if (-not $prefs) { $prefs = @{} }
  $prefs['download'] = @{ default_directory = "$product\downloads"; prompt_for_download = $false; directory_upgrade = $true }
  $prefs['savefile'] = @{ default_directory = "$product\downloads" }
  $prefs | ConvertTo-Json -Depth 20 -Compress | Set-Content -Encoding utf8NoBOM $prefsFile
  $chromeArgs = @("--user-data-dir=`"$dir`"", '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check')
  if ($env:PLANARIA_CHROME_ARGS) { $chromeArgs += $env:PLANARIA_CHROME_ARGS.Split(' ') }
  Start-Process -FilePath $chrome -ArgumentList $chromeArgs | Out-Null
  for ($i = 0; $i -lt 100 -and -not (Test-Lane); $i++) { Start-Sleep -Milliseconds 150 }
  if (-not (Test-Lane)) { throw "Chrome did not report a port. Close any Chrome window using $dir and run again." }
}

$port = (Get-Content $activePort)[0]
$url = "http://127.0.0.1:$port"
$cfg = Join-Path $root 'claude-mcp.json'
@{ mcpServers = @{
    planaria_browser = @{ command = 'cmd'; args = @('/c', 'npx', '-y', 'chrome-devtools-mcp@1.16.0', '--browserUrl', $url, '--usageStatistics=false', '--no-performance-crux', '--fileNavigations=false') }
    planaria_files = @{ command = 'cmd'; args = @('/c', 'npx', '-y', 'tsx', $filesServer, '--browser-url', $url, '--files-root', "$env:USERPROFILE\Planaria", '--product', $Name) }
} } | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8NoBOM $cfg

Write-Output "Lane '$Name': Chrome at $url (data folder: $dir)"
Write-Output ''
Write-Output 'Claude Code bound to this Chrome only:'
Write-Output "  claude --mcp-config `"$cfg`" --strict-mcp-config --disallowedTools mcp__planaria_browser__upload_file"
Write-Output ''
Write-Output 'Codex: run it in PowerShell (native Windows, not WSL) with the same two servers; see docs/browser-lane.md.'
Write-Output "Files: put screenshots in $product\store-assets\screenshots\, then ask the agent to click the site's upload button and attach the store-screenshots with planaria_files."
