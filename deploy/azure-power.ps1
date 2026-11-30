param(
  [ValidateSet("on", "off", "status", "logs")]
  [string]$Action = "status",
  [string]$ResourceGroup = "",
  [string]$AppName = ""
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "azure-common.ps1")

$envMap = Read-DotEnv (Join-Path $ProjectRoot ".env")
$ResourceGroup = Resolve-AzureSetting $ResourceGroup $envMap "AZURE_RESOURCE_GROUP" "rg-nazak-bot"
$AppName = Resolve-AzureSetting $AppName $envMap "AZURE_APP_NAME" "nazak-bot"

switch ($Action) {
  "on" {
    az containerapp update --name $AppName --resource-group $ResourceGroup --min-replicas 1 --max-replicas 1 --output table
  }
  "off" {
    az containerapp update --name $AppName --resource-group $ResourceGroup --min-replicas 0 --max-replicas 1 --output table
  }
  "status" {
    az containerapp show --name $AppName --resource-group $ResourceGroup --query "{name:name, resourceGroup:resourceGroup, provisioningState:properties.provisioningState, runningStatus:properties.runningStatus, ingress:properties.configuration.ingress, minReplicas:properties.template.scale.minReplicas, maxReplicas:properties.template.scale.maxReplicas, image:properties.template.containers[0].image}" -o json
  }
  "logs" {
    az containerapp logs show --name $AppName --resource-group $ResourceGroup --follow
  }
}
