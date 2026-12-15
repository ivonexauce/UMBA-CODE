# Sign a UMBA CODE Windows CLI executable with Authenticode.
#
# Usage: pwsh -NoProfile -File script/release/sign-windows.ps1 -Binary <path>
#
# When $env:UMBA_REQUIRE_SIGNING is 'true' the script fails closed unless the
# signing certificate and password are configured. Otherwise it prints a skip
# message and leaves the binary unsigned. Secrets are read from the environment
# only and the temporary PFX is deleted on exit.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Binary
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $Binary -PathType Leaf)) {
  throw "Binary not found: $Binary"
}

if ($env:UMBA_REQUIRE_SIGNING -ne 'true') {
  Write-Output 'Windows signing skipped: UMBA_REQUIRE_SIGNING is not true; artifact remains unsigned.'
  exit 0
}

foreach ($name in @('WINDOWS_SIGNING_CERTIFICATE', 'WINDOWS_SIGNING_CERTIFICATE_PASSWORD')) {
  if ([string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable($name))) {
    Write-Error "UMBA_REQUIRE_SIGNING=true but $name is not configured; refusing to produce an unsigned release artifact."
    exit 1
  }
}

if ($env:RUNNER_OS -and $env:RUNNER_OS -ne 'Windows' -and -not $IsWindows) {
  Write-Error 'Windows Authenticode signing requires a Windows runner.'
  exit 1
}

$timestampUrl = if ($env:WINDOWS_TIMESTAMP_URL) { $env:WINDOWS_TIMESTAMP_URL } else { 'http://timestamp.digicert.com' }
$signtool = Get-Command signtool.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1
if (-not $signtool) {
  $kits = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Directory -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending
  foreach ($kit in $kits) {
    $candidate = Join-Path $kit.FullName 'x64\signtool.exe'
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { $signtool = $candidate; break }
  }
}
if (-not $signtool) {
  Write-Error 'signtool.exe was not found; install the Windows SDK signing tools.'
  exit 1
}

$tempDir = Join-Path ([IO.Path]::GetTempPath()) ("umba-sign-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempDir | Out-Null
$pfx = Join-Path $tempDir 'signing.pfx'
try {
  [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:WINDOWS_SIGNING_CERTIFICATE))
  & $signtool sign /fd SHA256 /td SHA256 /tr $timestampUrl /f $pfx /p $env:WINDOWS_SIGNING_CERTIFICATE_PASSWORD $Binary
  if ($LASTEXITCODE -ne 0) { throw "signtool sign failed with exit code $LASTEXITCODE" }

  $signature = Get-AuthenticodeSignature -LiteralPath $Binary
  if ($signature.Status -ne 'Valid') {
    throw "Authenticode verification failed: $($signature.Status) $($signature.StatusMessage)"
  }
  if ($null -eq $signature.TimeStamperCertificate) {
    throw 'Authenticode signature is missing an RFC 3161 timestamp.'
  }
  Write-Output "Windows binary signed and verified ($($signature.SignerCertificate.Subject))."
}
finally {
  Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
}
