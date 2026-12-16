$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\bridge-machine-install.ps1')
$root = Join-Path (Split-Path $PSScriptRoot) ('.bridge-test-' + [guid]::NewGuid().ToString('N'))
function Assert($condition, $message) { if (-not $condition) { throw $message } }
function Put($file, $text) {
  New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
  [IO.File]::WriteAllText($file, $text)
}
function Get-Process { param($Name, $ErrorAction) if ($script:running) { return @{ Id = 123 } } }
try {
  $src = Join-Path $root 'source'
  $machine = Join-Path $root 'machine'
  $user = Join-Path $root 'user'
  Put (Join-Path $src 'manifest.json') '{"id":"com.orange.bridge","version":"1.0.59","name":"Bridge","host":{"minVersion":"23.3.0"}}'
  Put (Join-Path $src 'bridge.js') 'new code'
  Put (Join-Path $src 'index.html') 'html'
  Put (Join-Path $src 'garment-panel.js') 'panel'
  $preset = Join-Path $src 'presets\marquee.tpl'
  Put $preset 'new preset'
  foreach ($base in @($machine, $user)) {
    Put (Join-Path $base 'Plugins\External\com.orange.bridge_live\manifest.json') '{"id":"com.orange.bridge","version":"1.0.58"}'
    Put (Join-Path $base 'Plugins\External\com.orange.bridge_live\obsolete.js') 'old code'
    Put (Join-Path $base 'Plugins\External\com.orange.bridge_1.0.57\manifest.json') '{"id":"com.orange.bridge"}'
    Put (Join-Path $base 'Plugins\External\unrelated\manifest.json') '{"id":"other.plugin"}'
    Put (Join-Path $base 'PluginsInfo\v1\PS.json') '{"custom":"keep","plugins":[{"pluginId":"other.plugin"},{"pluginId":"com.orange.bridge","versionString":"1.0.58"}]}'
  }
  $script:running = $true
  try { Install-LifeBridge $src $machine $user; throw 'Expected process guard' }
  catch { Assert ($_.Exception.Message -eq 'PS_RUNNING') 'PS guard failed' }
  Assert (Test-Path (Join-Path $machine 'Plugins\External\com.orange.bridge_live\obsolete.js')) 'Running PS installation changed'
  $script:running = $false
  # An incomplete source must leave the existing installation untouched.
  Move-Item -LiteralPath $preset -Destination ($preset + '.bak')
  try { Install-LifeBridge $src $machine $user; throw 'Expected source validation failure' }
  catch { Assert ($_.Exception.Message -like 'Bridge source missing *') 'Missing source was accepted' }
  Assert (Test-Path (Join-Path $machine 'Plugins\External\com.orange.bridge_live\obsolete.js')) 'Incomplete package changed the current plugin'
  Move-Item -LiteralPath ($preset + '.bak') -Destination $preset
  # A corrupt registry must not leave a partial upgrade.
  $reg = Join-Path $user 'PluginsInfo\v1\PS.json'
  $userReg = [IO.File]::ReadAllText($reg)
  Put $reg '{broken'
  try { Install-LifeBridge $src $machine $user; throw 'Expected invalid registry failure' }
  catch { Assert ($_.Exception.Message -ne 'Expected invalid registry failure') 'Corrupt registry accepted' }
  Assert (Test-Path (Join-Path $machine 'Plugins\External\com.orange.bridge_live\obsolete.js')) 'Rollback did not restore old files'
  $restored = Get-Content (Join-Path $machine 'PluginsInfo\v1\PS.json') -Raw | ConvertFrom-Json
  Assert (@($restored.plugins | Where-Object pluginId -eq 'com.orange.bridge')[0].versionString -eq '1.0.58') 'Rollback did not restore registry'
  Put $reg $userReg
  # Force a failure after the machine registration and directory were replaced.
  $machineReg = Join-Path $machine 'PluginsInfo\v1\PS.json'
  $oldMachine = [IO.File]::ReadAllText($machineReg)
  $file = Get-Item -LiteralPath $reg
  $file.IsReadOnly = $true
  try {
    try { Install-LifeBridge $src $machine $user; throw 'Unexpected write to locked registry' }
    catch { Assert ($_.Exception.Message -ne 'Unexpected write to locked registry') 'Expected a failed second write' }
    Assert ([IO.File]::ReadAllText($machineReg) -ceq $oldMachine) 'First registry write was not rolled back'
    foreach ($base in @($machine, $user)) {
      Assert (Test-Path (Join-Path $base 'Plugins\External\com.orange.bridge_live\obsolete.js')) 'Failed to restore stable directory'
      Assert (Test-Path (Join-Path $base 'Plugins\External\com.orange.bridge_1.0.57\manifest.json')) 'Failed to restore version directory'
    }
  } finally { $file.IsReadOnly = $false }
  $result = Install-LifeBridge $src $machine $user
  Assert $result.ok 'Replacement failed'
  Assert ($result.removed -eq 4) 'Duplicate directories not removed'
  $installedPreset = Join-Path $machine 'Plugins\External\com.orange.bridge_live\presets\marquee.tpl'
  Assert ((Get-LifeBridgeHash $installedPreset) -eq (Get-LifeBridgeHash $preset)) 'Nested preset missing or changed'
  Assert (-not (Test-Path (Join-Path $machine 'Plugins\External\com.orange.bridge_live\obsolete.js'))) 'Obsolete file remains'
  Assert (-not (Test-Path (Join-Path $user 'Plugins\External\com.orange.bridge_live'))) 'Duplicate stable directory remains'
  foreach ($base in @($machine, $user)) {
    Assert (Test-Path (Join-Path $base 'Plugins\External\unrelated\manifest.json')) 'Unrelated plugin deleted'
    $data = Get-Content (Join-Path $base 'PluginsInfo\v1\PS.json') -Raw | ConvertFrom-Json
    Assert ($data.custom -eq 'keep') 'Registry metadata lost'
    Assert (@($data.plugins | Where-Object pluginId -eq 'other.plugin').Count -eq 1) 'Other registration lost'
  }
  $data = Get-Content $reg -Raw | ConvertFrom-Json
  Assert (@($data.plugins | Where-Object pluginId -eq 'com.orange.bridge').Count -eq 0) 'Duplicate registration remains'
  Remove-Item -LiteralPath $installedPreset
  $again = Install-LifeBridge $src $machine $user
  Assert ((Get-LifeBridgeHash $installedPreset) -eq (Get-LifeBridgeHash $preset)) 'Same-version recovery did not restore the preset'
  Assert $again.ok 'Repeated installation failed'
  $fresh = Join-Path $root 'fresh'
  $cleanMachine = Join-Path $root 'cleanMachine'
  Put (Join-Path $fresh 'PluginsInfo\v1\PS.json') '{"plugins":[{"pluginId":"com.orange.bridge","path":"$userPlugins\\External\\com.orange.bridge_live"}]}'
  Put (Join-Path $fresh 'Plugins\External\com.orange.bridge\old.js') 'legacy'
  $local = Install-LifeBridge $src $cleanMachine $fresh
  $info = Get-Content (Join-Path $fresh 'PluginsInfo\v1\PS.json') -Raw | ConvertFrom-Json
  Assert ($info.plugins.Count -eq 1 -and $info.plugins[0].path -ceq '$localPlugins\External\com.orange.bridge_live') 'Wrong user path token'
  Assert ($local.removed -eq 1 -and !(Test-Path $cleanMachine)) 'Unexpected machine install'
  Write-Output 'PASS: process guard, rollback, full replacement, duplicate cleanup, registry preservation, repeated installation.'
} finally {
  if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
