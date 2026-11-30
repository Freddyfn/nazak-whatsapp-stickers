function Read-DotEnv {
  param([string]$Path)
  $map = @{}
  if (!(Test-Path $Path)) { return $map }
  foreach ($line in Get-Content $Path) {
    $trimmed = $line.Trim()
    if (!$trimmed -or $trimmed.StartsWith("#")) { continue }
    $idx = $trimmed.IndexOf("=")
    if ($idx -lt 1) { continue }
    $k = $trimmed.Substring(0, $idx).Trim()
    $v = $trimmed.Substring($idx + 1).Trim()
    $map[$k] = $v
  }
  return $map
}

function Get-DeterministicAzureSuffix {
  param(
    [Parameter(Mandatory)][string]$Seed
  )
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Seed)
    $hash = $sha.ComputeHash($bytes)
    return ([System.BitConverter]::ToString($hash).Replace("-", "").Substring(0, 6).ToLowerInvariant())
  } finally {
    $sha.Dispose()
  }
}

function Resolve-AzureSetting {
  param(
    [string]$ExplicitValue,
    [hashtable]$EnvMap,
    [string]$EnvKey,
    [string]$Fallback
  )
  if ($ExplicitValue -and $ExplicitValue.Trim()) { return $ExplicitValue.Trim() }
  if ($EnvMap.ContainsKey($EnvKey) -and $EnvMap[$EnvKey].Trim()) { return $EnvMap[$EnvKey].Trim() }
  return $Fallback
}

function Invoke-Az {
  param(
    [Parameter(Mandatory)][string[]]$AzArgs,
    [string]$ErrorMessage = "Error executing az command."
  )
  $output = & az @AzArgs
  if ($LASTEXITCODE -ne 0) {
    throw "$ErrorMessage (exit code $LASTEXITCODE)"
  }
  return $output
}

function Test-AzOk {
  param([Parameter(Mandatory)][string[]]$AzArgs)
  $null = & az @AzArgs 2>$null
  return ($LASTEXITCODE -eq 0)
}

function Ensure-AzProvider {
  param([string]$Namespace)
  $state = & az provider show --namespace $Namespace --query registrationState -o tsv 2>$null
  if ($LASTEXITCODE -ne 0 -or $state -ne "Registered") {
    Write-Host "    Registering Azure provider $Namespace..." -ForegroundColor Yellow
    $null = Invoke-Az -AzArgs @("provider", "register", "--namespace", $Namespace, "--wait") -ErrorMessage "Failed to register provider $Namespace."
  }
}
