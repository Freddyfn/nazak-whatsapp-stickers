param(
  [ValidateSet("upload", "remote")]
  [string]$Mode = "upload",
  [string]$ResourceGroup = "",
  [string]$AppName = "",
  [string]$StorageAccountName = "",
  [string]$ShareName = "",
  [switch]$FollowLogs
)

$ErrorActionPreference = "Continue"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot
. (Join-Path $PSScriptRoot "azure-common.ps1")

$envMap = Read-DotEnv (Join-Path $ProjectRoot ".env")
$ResourceGroup = Resolve-AzureSetting $ResourceGroup $envMap "AZURE_RESOURCE_GROUP" "rg-nazak-bot"
$AppName = Resolve-AzureSetting $AppName $envMap "AZURE_APP_NAME" "nazak-bot"
$ShareName = Resolve-AzureSetting $ShareName $envMap "AZURE_SHARE_NAME" "nazakdata"

if (!$StorageAccountName) {
  if ($envMap.ContainsKey("AZURE_STORAGE_ACCOUNT") -and $envMap["AZURE_STORAGE_ACCOUNT"].Trim()) {
    $StorageAccountName = $envMap["AZURE_STORAGE_ACCOUNT"].Trim()
  } else {
    $subId = Invoke-Az -AzArgs @("account", "show", "--query", "id", "-o", "tsv") -ErrorMessage "No active Azure CLI session."
    $StorageAccountName = "stnazak$(Get-DeterministicAzureSuffix "$subId|$ResourceGroup")"
  }
}

if ($Mode -eq "upload" -and !(Test-Path (Join-Path $ProjectRoot "auth_info\creds.json"))) {
  throw "Local auth_info\creds.json not found. Link locally first (iniciar-panel.bat or npm start), stop the local bot, then retry."
}

$storageKey = (& az storage account keys list --resource-group $ResourceGroup --account-name $StorageAccountName --query "[0].value" -o tsv) | Select-Object -First 1
if ($LASTEXITCODE -ne 0 -or !$storageKey) {
  throw "Could not retrieve storage key for $StorageAccountName in $ResourceGroup."
}

Write-Host "1/4 Stopping Azure replica ($AppName)..." -ForegroundColor Cyan
$null = & az containerapp update --name $AppName --resource-group $ResourceGroup --min-replicas 0 --max-replicas 1 --output none
if ($LASTEXITCODE -ne 0) { throw "Failed scaling to 0." }

Write-Host "2/4 Clearing previous session in Azure Files ($ShareName/auth_info)..." -ForegroundColor Cyan
$null = & az storage file delete-batch --account-name $StorageAccountName --account-key $storageKey --source "$ShareName/auth_info" --output none 2>$null
$null = & az storage directory create --account-name $StorageAccountName --account-key $storageKey --share-name $ShareName --name "auth_info" --output none
if ($LASTEXITCODE -ne 0) { throw "Failed recreating auth_info directory in Azure Files." }

if ($Mode -eq "upload") {
  Write-Host "3/4 Uploading local auth_info/ to Azure Files..." -ForegroundColor Yellow
  $null = & az storage file upload-batch --account-name $StorageAccountName --account-key $storageKey --destination $ShareName --destination-path "auth_info" --source (Join-Path $ProjectRoot "auth_info") --no-progress --output none
  if ($LASTEXITCODE -ne 0) { throw "Failed uploading auth_info." }
} else {
  Write-Host "3/4 Remote mode: container will emit a new QR/pairing code on boot." -ForegroundColor Yellow
}

Write-Host "4/4 Starting Azure replica ($AppName)..." -ForegroundColor Cyan
$null = & az containerapp update --name $AppName --resource-group $ResourceGroup --min-replicas 1 --max-replicas 1 --output none
if ($LASTEXITCODE -ne 0) { throw "Failed scaling to 1." }

if ($Mode -eq "remote" -or $FollowLogs) {
  Write-Host "`n📡 Streaming live logs (Ctrl+C exits logs without stopping the bot)..." -ForegroundColor Green
  & az containerapp logs show --name $AppName --resource-group $ResourceGroup --follow
} else {
  Write-Host "`n✅ Session relinked in Azure. View logs: .\deploy\azure-power.ps1 -Action logs" -ForegroundColor Green
}
