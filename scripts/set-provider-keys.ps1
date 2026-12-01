# Prompts for the upstream provider keys and writes them to veil/.env.providers (gitignored).
# Input is hidden. Press Enter on a prompt to keep the value already saved for it.
# Every line already in the file is kept, including keys this script does not ask for.
#   -Only MAGIC_HOUR_API_KEY   asks for just that key (comma-separate several names).
param([string]$Only = "")
$ErrorActionPreference = "Stop"
$file = Join-Path $PSScriptRoot "..\.env.providers"

$current = [ordered]@{}
if (Test-Path $file) {
  foreach ($line in Get-Content $file) {
    if ($line -match '^\s*([A-Z_]+)=(.*)$') { $current[$Matches[1]] = $Matches[2] }
  }
}

$keys = [ordered]@{
  "ANTHROPIC_API_KEY"     = "Anthropic API key (sk-ant-...)"
  "OPENAI_COMPAT_API_KEY" = "NVIDIA API key (nvapi-...)"
  "KIE_API_KEY"           = "KIE API key"
  "OPENAI_API_KEY"        = "OpenAI API key (sk-...)"
  "GEMINI_API_KEY"        = "Gemini API key"
  "MAGIC_HOUR_API_KEY"    = "Magic Hour API key"
}
$ask = if ($Only) { $Only.Split(",") | ForEach-Object { $_.Trim() } } else { $keys.Keys }

function Read-Secret([string]$label, [string]$name) {
  $has = $current.Contains($name) -and $current[$name]
  $hint = if ($has) { " (Enter = keep saved value)" } else { " (Enter = skip)" }
  $sec = Read-Host -AsSecureString "$label$hint"
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  if ($plain) { $current[$name] = $plain.Trim() }
}

Write-Host ""
Write-Host "Hollow provider keys. Nothing you type is shown." -ForegroundColor Cyan
Write-Host ""
foreach ($k in $ask) {
  $label = if ($keys.Contains($k)) { $keys[$k] } else { $k }
  Read-Secret $label $k
}
if ($current["OPENAI_COMPAT_API_KEY"] -and -not $current["OPENAI_COMPAT_BASE_URL"]) { $current["OPENAI_COMPAT_BASE_URL"] = "https://integrate.api.nvidia.com/v1" }

$out = @("# Written by scripts/set-provider-keys.ps1. Do not commit.")
foreach ($k in $current.Keys) { if ($current[$k]) { $out += "$k=$($current[$k])" } }
[IO.File]::WriteAllLines((Resolve-Path -LiteralPath (Split-Path $file)).Path + "\.env.providers", $out)

Write-Host ""
foreach ($k in $keys.Keys) {
  $state = if ($current[$k]) { "saved" } else { "empty" }
  Write-Host ("  {0,-24} {1}" -f $k, $state)
}
Write-Host ""
Write-Host "Done. Tell Claude 'udah' and it will restart the API." -ForegroundColor Green
