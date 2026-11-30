param(
  [string]$ResourceGroup = "",
  [string]$Location = "",
  [string]$AcrName = "",
  [string]$LogWorkspaceName = "",
  [string]$EnvironmentName = "",
  [string]$AppName = "",
  [string]$IdentityName = "",
  [string]$StorageAccountName = "",
  [string]$ShareName = "",
  [switch]$UploadLocalSession
)

# Use Continue so native stderr warnings from az CLI don't trigger false NativeCommandError;
# every az call explicitly checks $LASTEXITCODE via Invoke-Az / Test-AzOk.
$ErrorActionPreference = "Continue"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot
. (Join-Path $PSScriptRoot "azure-common.ps1")

$envMap = Read-DotEnv (Join-Path $ProjectRoot ".env")

$ResourceGroup = Resolve-AzureSetting $ResourceGroup $envMap "AZURE_RESOURCE_GROUP" "rg-nazak-bot"
$Location = Resolve-AzureSetting $Location $envMap "AZURE_LOCATION" "northcentralus"
$LogWorkspaceName = Resolve-AzureSetting $LogWorkspaceName $envMap "AZURE_LOG_WORKSPACE" "log-nazak-bot"
$EnvironmentName = Resolve-AzureSetting $EnvironmentName $envMap "AZURE_ENVIRONMENT_NAME" "env-nazak-bot"
$AppName = Resolve-AzureSetting $AppName $envMap "AZURE_APP_NAME" "nazak-bot"
$IdentityName = Resolve-AzureSetting $IdentityName $envMap "AZURE_IDENTITY_NAME" "id-nazak-pull"
$ShareName = Resolve-AzureSetting $ShareName $envMap "AZURE_SHARE_NAME" "nazakdata"

$authMethod = if ($envMap["AUTH_METHOD"]) { $envMap["AUTH_METHOD"].Trim().ToLowerInvariant() } else { "qr" }
$botPhone = if ($envMap["BOT_PHONE_NUMBER"]) { ($envMap["BOT_PHONE_NUMBER"] -replace "\D", "") } else { "" }
$adminPhone = if ($envMap["ADMIN_PHONE_NUMBER"]) { ($envMap["ADMIN_PHONE_NUMBER"] -replace "\D", "") } else { "" }
$packName = if ($envMap["STICKER_PACK_NAME"]) { $envMap["STICKER_PACK_NAME"] } else { "Nazak Stickers" }
$author = if ($envMap["STICKER_AUTHOR"]) { $envMap["STICKER_AUTHOR"] } else { "Nazak" }
$maxWebpKb = if ($envMap["MAX_WEBP_KB"]) { $envMap["MAX_WEBP_KB"] } else { "850" }
$allowGroups = if ($envMap["ALLOW_GROUPS"]) { $envMap["ALLOW_GROUPS"] } else { "false" }
$alertWebhook = if ($envMap["ALERT_WEBHOOK_URL"]) { $envMap["ALERT_WEBHOOK_URL"] } else { "" }

if (!$adminPhone) {
  throw "ADMIN_PHONE_NUMBER is required in .env before deploying. Run 'npm run setup' first."
}
if ($authMethod -eq "pairing" -and !$botPhone) {
  throw "BOT_PHONE_NUMBER is required in .env when AUTH_METHOD=pairing (or set AUTH_METHOD=qr)."
}

Write-Host "0/8 Building local TypeScript project (npm run build)..." -ForegroundColor Cyan
& npm run build
if ($LASTEXITCODE -ne 0) { throw "Failed to build dist/ locally." }

Write-Host "1/8 Verifying Azure CLI session and resource providers..." -ForegroundColor Cyan
$subId = Invoke-Az -AzArgs @("account", "show", "--query", "id", "-o", "tsv") -ErrorMessage "No active Azure CLI session. Run 'az login' first."
if (!$subId) { throw "No active Azure subscription found." }

$suffix = Get-DeterministicAzureSuffix "$subId|$ResourceGroup"
$AcrName = Resolve-AzureSetting $AcrName $envMap "AZURE_ACR_NAME" "acrnazak$suffix"
$StorageAccountName = Resolve-AzureSetting $StorageAccountName $envMap "AZURE_STORAGE_ACCOUNT" "stnazak$suffix"

Ensure-AzProvider "Microsoft.Storage"
Ensure-AzProvider "Microsoft.ManagedIdentity"
Ensure-AzProvider "Microsoft.ContainerRegistry"
Ensure-AzProvider "Microsoft.OperationalInsights"
Ensure-AzProvider "Microsoft.App"

Write-Host "2/8 Ensuring isolated Resource Group ($ResourceGroup in $Location)..." -ForegroundColor Cyan
$null = Invoke-Az -AzArgs @("group", "create", "--name", $ResourceGroup, "--location", $Location, "--output", "none") -ErrorMessage "Failed to create Resource Group $ResourceGroup."

Write-Host "3/8 Ensuring hardened Storage Account ($StorageAccountName) and app code..." -ForegroundColor Cyan
if (!(Test-AzOk -AzArgs @("storage", "account", "show", "--name", $StorageAccountName, "--resource-group", $ResourceGroup, "--query", "name", "-o", "tsv"))) {
  $null = Invoke-Az -AzArgs @(
    "storage", "account", "create",
    "--name", $StorageAccountName,
    "--resource-group", $ResourceGroup,
    "--location", $Location,
    "--sku", "Standard_LRS",
    "--kind", "StorageV2",
    "--min-tls-version", "TLS1_2",
    "--https-only", "true",
    "--allow-blob-public-access", "false",
    "--allow-cross-tenant-replication", "false",
    "--output", "none"
  ) -ErrorMessage "Failed to create Storage Account $StorageAccountName."
} else {
  $null = Invoke-Az -AzArgs @(
    "storage", "account", "update",
    "--name", $StorageAccountName,
    "--resource-group", $ResourceGroup,
    "--min-tls-version", "TLS1_2",
    "--https-only", "true",
    "--allow-blob-public-access", "false",
    "--allow-cross-tenant-replication", "false",
    "--output", "none"
  ) -ErrorMessage "Failed to update security settings on $StorageAccountName."
}

$storageKey = (Invoke-Az -AzArgs @("storage", "account", "keys", "list", "--resource-group", $ResourceGroup, "--account-name", $StorageAccountName, "--query", "[0].value", "-o", "tsv") -ErrorMessage "Failed to retrieve storage key for $StorageAccountName.") | Select-Object -First 1
if (!$storageKey) { throw "Empty storage key for $StorageAccountName." }

$null = Invoke-Az -AzArgs @("storage", "share", "create", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--name", $ShareName, "--quota", "1", "--output", "none") -ErrorMessage "Failed to create File Share $ShareName."
$null = Invoke-Az -AzArgs @("storage", "directory", "create", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--share-name", $ShareName, "--name", "auth_info", "--output", "none") -ErrorMessage "Failed to create auth_info directory in Azure Files."
$null = Invoke-Az -AzArgs @("storage", "directory", "create", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--share-name", $ShareName, "--name", "data", "--output", "none") -ErrorMessage "Failed to create data directory in Azure Files."
$null = Invoke-Az -AzArgs @("storage", "directory", "create", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--share-name", $ShareName, "--name", "app", "--output", "none") -ErrorMessage "Failed to create app directory in Azure Files."

# Stage minimal app bundle (dist + package manifests only; never .env or node_modules)
$appStageDir = Join-Path ([System.IO.Path]::GetTempPath()) "nazak-app-stage-$([System.Guid]::NewGuid().ToString('N'))"
try {
  New-Item -ItemType Directory -Path $appStageDir -Force | Out-Null
  Copy-Item (Join-Path $ProjectRoot "package.json") $appStageDir
  Copy-Item (Join-Path $ProjectRoot "package-lock.json") $appStageDir
  Copy-Item (Join-Path $ProjectRoot "dist") (Join-Path $appStageDir "dist") -Recurse

  $null = Invoke-Az -AzArgs @("storage", "file", "delete-batch", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--source", "$ShareName/app", "--output", "none") -ErrorMessage "Failed to clean previous app bundle."
  $null = Invoke-Az -AzArgs @("storage", "directory", "create", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--share-name", $ShareName, "--name", "app", "--output", "none") -ErrorMessage "Failed to recreate app directory in Azure Files."
  $null = Invoke-Az -AzArgs @("storage", "file", "upload-batch", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--destination", $ShareName, "--destination-path", "app", "--source", $appStageDir, "--no-progress", "--output", "none") -ErrorMessage "Failed uploading compiled code to Azure Files."
} finally {
  Remove-Item -Path $appStageDir -Recurse -Force -ErrorAction SilentlyContinue
}

if ($UploadLocalSession) {
  Write-Host "    Uploading local auth_info/ and data/ to Azure Files..." -ForegroundColor Yellow
  if (Test-Path (Join-Path $ProjectRoot "auth_info")) {
    $null = Invoke-Az -AzArgs @("storage", "file", "upload-batch", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--destination", $ShareName, "--destination-path", "auth_info", "--source", (Join-Path $ProjectRoot "auth_info"), "--no-progress", "--output", "none") -ErrorMessage "Error uploading auth_info to Azure Files."
  }
  if (Test-Path (Join-Path $ProjectRoot "data")) {
    $null = Invoke-Az -AzArgs @("storage", "file", "upload-batch", "--account-name", $StorageAccountName, "--account-key", $storageKey, "--destination", $ShareName, "--destination-path", "data", "--source", (Join-Path $ProjectRoot "data"), "--no-progress", "--output", "none") -ErrorMessage "Error uploading data to Azure Files."
  }
}

Write-Host "4/8 Configuring private ACR without admin user ($AcrName) + Managed Identity ($IdentityName)..." -ForegroundColor Cyan
if (!(Test-AzOk -AzArgs @("acr", "show", "--name", $AcrName, "--resource-group", $ResourceGroup, "--query", "name", "-o", "tsv"))) {
  $null = Invoke-Az -AzArgs @(
    "acr", "create",
    "--name", $AcrName,
    "--resource-group", $ResourceGroup,
    "--location", $Location,
    "--sku", "Basic",
    "--admin-enabled", "false",
    "--output", "none"
  ) -ErrorMessage "Failed to create ACR $AcrName."
} else {
  $null = Invoke-Az -AzArgs @("acr", "update", "--name", $AcrName, "--resource-group", $ResourceGroup, "--admin-enabled", "false", "--output", "none") -ErrorMessage "Failed disabling admin user on ACR $AcrName."
}

$acrId = Invoke-Az -AzArgs @("acr", "show", "--name", $AcrName, "--resource-group", $ResourceGroup, "--query", "id", "-o", "tsv") -ErrorMessage "Failed getting ID for $AcrName."
$acrServer = Invoke-Az -AzArgs @("acr", "show", "--name", $AcrName, "--resource-group", $ResourceGroup, "--query", "loginServer", "-o", "tsv") -ErrorMessage "Failed getting loginServer for $AcrName."

if (!(Test-AzOk -AzArgs @("identity", "show", "--name", $IdentityName, "--resource-group", $ResourceGroup, "--query", "name", "-o", "tsv"))) {
  $null = Invoke-Az -AzArgs @("identity", "create", "--name", $IdentityName, "--resource-group", $ResourceGroup, "--location", $Location, "--output", "none") -ErrorMessage "Failed creating Managed Identity $IdentityName."
}
$identityId = Invoke-Az -AzArgs @("identity", "show", "--name", $IdentityName, "--resource-group", $ResourceGroup, "--query", "id", "-o", "tsv") -ErrorMessage "Failed getting ID for $IdentityName."
$identityPrincipalId = Invoke-Az -AzArgs @("identity", "show", "--name", $IdentityName, "--resource-group", $ResourceGroup, "--query", "principalId", "-o", "tsv") -ErrorMessage "Failed getting principalId for $IdentityName."

$hasRole = & az role assignment list --assignee $identityPrincipalId --scope $acrId --role AcrPull --query "[0].id" -o tsv 2>$null
if ($LASTEXITCODE -ne 0 -or !$hasRole) {
  $null = Invoke-Az -AzArgs @(
    "role", "assignment", "create",
    "--assignee-object-id", $identityPrincipalId,
    "--assignee-principal-type", "ServicePrincipal",
    "--role", "AcrPull",
    "--scope", $acrId,
    "--output", "none"
  ) -ErrorMessage "Failed assigning AcrPull role to $IdentityName."
  Write-Host "    Waiting for RBAC propagation (15s)..." -ForegroundColor Yellow
  Start-Sleep -Seconds 15
}

Write-Host "5/8 Importing base image (node:22-alpine) into private ACR ($AcrName)..." -ForegroundColor Cyan
if (!(Test-AzOk -AzArgs @("acr", "repository", "show", "--name", $AcrName, "--image", "node:22-alpine"))) {
  $null = Invoke-Az -AzArgs @("acr", "import", "--name", $AcrName, "--source", "docker.io/library/node:22-alpine", "--image", "node:22-alpine", "--output", "none") -ErrorMessage "Failed importing node:22-alpine to $AcrName."
}

Write-Host "6/8 Creating Log Analytics ($LogWorkspaceName) and isolated WorkloadProfiles environment ($EnvironmentName)..." -ForegroundColor Cyan
if (!(Test-AzOk -AzArgs @("monitor", "log-analytics", "workspace", "show", "--workspace-name", $LogWorkspaceName, "--resource-group", $ResourceGroup, "--query", "name", "-o", "tsv"))) {
  $null = Invoke-Az -AzArgs @("monitor", "log-analytics", "workspace", "create", "--workspace-name", $LogWorkspaceName, "--resource-group", $ResourceGroup, "--location", $Location, "--output", "none") -ErrorMessage "Failed creating Log Analytics $LogWorkspaceName."
}
$logCustomerId = Invoke-Az -AzArgs @("monitor", "log-analytics", "workspace", "show", "--workspace-name", $LogWorkspaceName, "--resource-group", $ResourceGroup, "--query", "customerId", "-o", "tsv") -ErrorMessage "Failed getting customerId for $LogWorkspaceName."
$logSharedKey = Invoke-Az -AzArgs @("monitor", "log-analytics", "workspace", "get-shared-keys", "--workspace-name", $LogWorkspaceName, "--resource-group", $ResourceGroup, "--query", "primarySharedKey", "-o", "tsv") -ErrorMessage "Failed getting primarySharedKey for $LogWorkspaceName."

$envApiUrl = "https://management.azure.com/subscriptions/$subId/resourceGroups/$ResourceGroup/providers/Microsoft.App/managedEnvironments/${EnvironmentName}?api-version=2026-07-01"
$envMode = & az rest --method get --url $envApiUrl --query "properties.environmentMode" -o tsv 2>$null
if ($LASTEXITCODE -eq 0 -and $envMode -eq "Express") {
  Write-Host "    Existing environment $EnvironmentName was Express mode (no Azure Files support). Recreating as WorkloadProfiles..." -ForegroundColor Yellow
  $null = Invoke-Az -AzArgs @("containerapp", "env", "delete", "--name", $EnvironmentName, "--resource-group", $ResourceGroup, "--yes") -ErrorMessage "Failed deleting Express environment $EnvironmentName."
}

if (!(Test-AzOk -AzArgs @("containerapp", "env", "show", "--name", $EnvironmentName, "--resource-group", $ResourceGroup, "--query", "name", "-o", "tsv"))) {
  $envJsonPath = Join-Path ([System.IO.Path]::GetTempPath()) "nazak-env-$([System.Guid]::NewGuid().ToString('N')).json"
  try {
    $envPayload = @{
      location   = $Location
      properties = @{
        environmentMode      = "WorkloadProfiles"
        appLogsConfiguration = @{
          destination               = "log-analytics"
          logAnalyticsConfiguration = @{
            customerId = $logCustomerId
            sharedKey  = $logSharedKey
          }
        }
        workloadProfiles     = @(
          @{
            name                = "Consumption"
            workloadProfileType = "Consumption"
          }
        )
      }
    } | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText($envJsonPath, $envPayload, [System.Text.UTF8Encoding]::new($false))
    $null = Invoke-Az -AzArgs @("rest", "--method", "put", "--url", $envApiUrl, "--headers", "Content-Type=application/json", "--body", "@$envJsonPath", "--output", "none") -ErrorMessage "Failed creating Container Apps Environment $EnvironmentName."
  } finally {
    Remove-Item -Path $envJsonPath -Force -ErrorAction SilentlyContinue
  }
}

$envState = ""
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  $envState = Invoke-Az -AzArgs @("containerapp", "env", "show", "--name", $EnvironmentName, "--resource-group", $ResourceGroup, "--query", "properties.provisioningState", "-o", "tsv") -ErrorMessage "Failed checking provisioning state for $EnvironmentName."
  if ($envState -eq "Succeeded") { break }
  if ($envState -in @("Failed", "Canceled")) { throw "Environment $EnvironmentName provisioning ended with state $envState." }
  Write-Host "    Waiting for $EnvironmentName provisioning (state: $envState)..." -ForegroundColor Gray
  Start-Sleep -Seconds 10
}
if ($envState -ne "Succeeded") {
  throw "Timed out waiting for $EnvironmentName provisioning (last state: $envState)."
}
$envId = Invoke-Az -AzArgs @("containerapp", "env", "show", "--name", $EnvironmentName, "--resource-group", $ResourceGroup, "--query", "id", "-o", "tsv") -ErrorMessage "Failed getting ID for $EnvironmentName."

Write-Host "7/8 Binding Azure Files share to isolated environment $EnvironmentName..." -ForegroundColor Cyan
$storageMountName = "nazakstorage"
$null = Invoke-Az -AzArgs @(
  "containerapp", "env", "storage", "set",
  "--name", $EnvironmentName,
  "--resource-group", $ResourceGroup,
  "--storage-name", $storageMountName,
  "--azure-file-account-name", $StorageAccountName,
  "--azure-file-account-key", $storageKey,
  "--azure-file-share-name", $ShareName,
  "--access-mode", "ReadWrite",
  "--output", "none"
) -ErrorMessage "Failed binding storage in $EnvironmentName."

$yamlPath = Join-Path ([System.IO.Path]::GetTempPath()) "nazak-containerapp-$([System.Guid]::NewGuid().ToString('N')).yaml"
$secretsBlock = if ($alertWebhook) {
@"
    secrets:
      - name: alert-webhook
        value: "$alertWebhook"
"@
} else { "" }

$alertEnvBlock = if ($alertWebhook) {
@"
          - name: ALERT_WEBHOOK_URL
            secretRef: alert-webhook
"@
} else { "" }

$deployNonce = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$bootCmd = 'set -e; apk add --no-cache ffmpeg fontconfig ttf-dejavu su-exec; mkdir -p /app/runtime /app/storage/auth_info /app/storage/data; cp /app/storage/app/package.json /app/storage/app/package-lock.json /app/runtime/; rm -rf /app/runtime/dist && cp -r /app/storage/app/dist /app/runtime/dist; cd /app/runtime; npm ci --omit=dev --ignore-scripts --no-audit --no-fund; chown -R node:node /app/runtime; exec su-exec node node /app/runtime/dist/index.js'

$yamlContent = @"
location: $Location
identity:
  type: UserAssigned
  userAssignedIdentities:
    ${identityId}: {}
properties:
  environmentId: $envId
  configuration:
    activeRevisionsMode: Single
$secretsBlock
    registries:
      - server: $acrServer
        identity: $identityId
  template:
    volumes:
      - name: nazakstorage
        storageType: AzureFile
        storageName: $storageMountName
    containers:
      - name: $AppName
        image: ${acrServer}/node:22-alpine
        command:
          - /bin/sh
          - -c
          - "$bootCmd"
        resources:
          cpu: 0.5
          memory: 1.0Gi
        env:
          - name: DEPLOY_REV
            value: "$deployNonce"
          - name: NODE_ENV
            value: "production"
          - name: BOT_PHONE_NUMBER
            value: "$botPhone"
          - name: ADMIN_PHONE_NUMBER
            value: "$adminPhone"
          - name: AUTH_METHOD
            value: "$authMethod"
          - name: STICKER_PACK_NAME
            value: "$packName"
          - name: STICKER_AUTHOR
            value: "$author"
          - name: MAX_WEBP_KB
            value: "$maxWebpKb"
          - name: ALLOW_GROUPS
            value: "$allowGroups"
          - name: AUTH_DIR
            value: "/app/storage/auth_info"
          - name: DATA_DIR
            value: "/app/storage/data"
          - name: FFMPEG_PATH
            value: "/usr/bin/ffmpeg"
          - name: FFPROBE_PATH
            value: "/usr/bin/ffprobe"
          - name: HEALTH_PORT
            value: "8080"
          - name: LOG_LEVEL
            value: "info"
$alertEnvBlock
        volumeMounts:
          - volumeName: nazakstorage
            mountPath: /app/storage
        probes:
          - type: Startup
            httpGet:
              path: /health
              port: 8080
            initialDelaySeconds: 15
            periodSeconds: 5
            failureThreshold: 36
          - type: Liveness
            httpGet:
              path: /health
              port: 8080
            periodSeconds: 30
            failureThreshold: 3
    scale:
      minReplicas: 1
      maxReplicas: 1
"@

try {
  [System.IO.File]::WriteAllText($yamlPath, $yamlContent, [System.Text.UTF8Encoding]::new($false))

  Write-Host "8/8 Deploying private Container App ($AppName, no public ingress)..." -ForegroundColor Cyan
  if (Test-AzOk -AzArgs @("containerapp", "show", "--name", $AppName, "--resource-group", $ResourceGroup, "--query", "name", "-o", "tsv")) {
    $null = Invoke-Az -AzArgs @("containerapp", "update", "--name", $AppName, "--resource-group", $ResourceGroup, "--yaml", $yamlPath, "--output", "none") -ErrorMessage "Error updating Container App $AppName."
  } else {
    $null = Invoke-Az -AzArgs @("containerapp", "create", "--name", $AppName, "--resource-group", $ResourceGroup, "--yaml", $yamlPath, "--output", "none") -ErrorMessage "Error creating Container App $AppName."
  }
} finally {
  Remove-Item -Path $yamlPath -Force -ErrorAction SilentlyContinue
}

Write-Host "`n✅ Isolated Azure deployment completed in $ResourceGroup ($AppName)." -ForegroundColor Green
Write-Host "   • No public ingress or open inbound ports." -ForegroundColor Gray
Write-Host "   • Storage Account ($StorageAccountName): HTTPS + TLS 1.2 + public blob access disabled." -ForegroundColor Gray
Write-Host "   • Logs:  .\deploy\azure-power.ps1 -Action logs" -ForegroundColor Gray
Write-Host "   • Power: .\deploy\azure-power.ps1 -Action off | on" -ForegroundColor Gray
