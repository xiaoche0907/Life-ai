# Replace the bridge at one level only. Keep existing machine installations shared.
param([string]$Src, [string]$UserRoot = (Join-Path $env:APPDATA 'Adobe\UXP'))

function Get-LifeBridgeHash($File) {
  $hash = [Security.Cryptography.SHA256]::Create()
  try { return [Convert]::ToBase64String($hash.ComputeHash([IO.File]::ReadAllBytes($File))) }
  finally { $hash.Dispose() }
}

function Install-LifeBridge($Source, $MachineRoot, $UserRoot) {
  $ErrorActionPreference = 'Stop'
  $id = 'com.orange.bridge'
  $stable = $id + '_live'
  $mf = Get-Content -LiteralPath (Join-Path $Source 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($mf.id -ne $id) { throw 'Invalid bridge manifest' }
  foreach ($name in @('index.html', 'bridge.js', 'garment-panel.js', 'presets\marquee.tpl')) {
    if (!(Test-Path -LiteralPath (Join-Path $Source $name) -PathType Leaf)) { throw "Bridge source missing $name" }
  }
  if (Get-Process -Name Photoshop -ErrorAction SilentlyContinue) { throw 'PS_RUNNING' }

  $machineBase = Join-Path $MachineRoot 'Plugins\External'
  $machineReg = Join-Path $MachineRoot 'PluginsInfo\v1\PS.json'
  $target = $UserRoot
  $token = '$localPlugins'
  if (((Test-Path -LiteralPath $machineBase) -and (Get-ChildItem -LiteralPath $machineBase -Directory -Force | Where-Object { $_.Name -eq $id -or $_.Name.StartsWith($id + '_') })) -or
      ((Test-Path -LiteralPath $machineReg) -and (([IO.File]::ReadAllText($machineReg) | ConvertFrom-Json).plugins | Where-Object pluginId -eq $id))) {
    $target = $MachineRoot
    $token = '$systemPlugins'
  }
  $external = Join-Path $target 'Plugins\External'
  $dest = Join-Path $external $stable
  $suffix = [guid]::NewGuid().ToString('N')
  $stage = Join-Path $external ('.life-bridge-stage-' + $suffix)
  $moved = @()
  $registries = @()
  $installed = $false
  try {
    foreach ($root in @($MachineRoot, $UserRoot) | Select-Object -Unique) {
      $reg = Join-Path $root 'PluginsInfo\v1\PS.json'
      $raw = if (Test-Path -LiteralPath $reg) { [IO.File]::ReadAllText($reg) } else { $null }
      if ($null -eq $raw -and $root -ne $target) { continue }
      $data = if ($null -ne $raw) { ConvertFrom-Json -InputObject $raw } else { [pscustomobject]@{plugins = @()} }
      if ($null -eq $data -or $null -eq $data.PSObject.Properties['plugins']) { throw 'Invalid Photoshop plugin registry' }
      if ($data.plugins -isnot [Array]) { throw 'Invalid Photoshop plugins list' }
      if ($root -ne $target -and !($data.plugins | Where-Object pluginId -eq $id)) { continue }
      $data.plugins = @($data.plugins | Where-Object { $_.pluginId -ne $id })
      if ($root -eq $target) {
        $data.plugins += [pscustomobject]@{
          hostMinVersion = $mf.host.minVersion; name = $mf.name; path = ($token + '\External\' + $stable)
          pluginId = $id; status = 'enabled'; type = 'uxp'; versionString = $mf.version
        }
      }
      $registries += @{ path = $reg; raw = $raw; next = ($data | ConvertTo-Json -Depth 20); written = $false }
    }
    New-Item -ItemType Directory -Force -Path $stage | Out-Null
    Get-ChildItem -LiteralPath $Source -Force | Copy-Item -Destination $stage -Recurse -Force
    foreach ($file in Get-ChildItem -LiteralPath $Source -File -Recurse -Force) {
      $copy = Join-Path $stage $file.FullName.Substring($Source.TrimEnd('\', '/').Length + 1)
      if ((Get-LifeBridgeHash $copy) -ne (Get-LifeBridgeHash $file.FullName)) { throw "Bridge copy failed: $($file.Name)" }
    }
    if (Get-Process -Name Photoshop -ErrorAction SilentlyContinue) { throw 'PS_RUNNING' }
    foreach ($root in @($MachineRoot, $UserRoot) | Select-Object -Unique) {
      $base = Join-Path $root 'Plugins\External'
      if (!(Test-Path -LiteralPath $base)) { continue }
      foreach ($dir in Get-ChildItem -LiteralPath $base -Directory -Force | Where-Object { $_.Name -eq $id -or $_.Name.StartsWith($id + '_') }) {
        if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected bridge directory link' }
        $manifest = Join-Path $dir.FullName 'manifest.json'
        if (Test-Path -LiteralPath $manifest) {
          $owner = $null
          try { $owner = ([IO.File]::ReadAllText($manifest) | ConvertFrom-Json).id } catch { $owner = $null }
          if ($owner -and $owner -ne $id) { throw "Unexpected plugin in $($dir.Name)" }
        }
        $backup = Join-Path $base ('.life-bridge-backup-' + $suffix + '-' + $dir.Name)
        Move-Item -LiteralPath $dir.FullName -Destination $backup
        $moved += @{ old = $dir.FullName; backup = $backup }
      }
    }
    Move-Item -LiteralPath $stage -Destination $dest
    $installed = $true
    foreach ($reg in $registries) {
      New-Item -ItemType Directory -Force -Path (Split-Path $reg.path) | Out-Null
      if ((Test-Path -LiteralPath $reg.path) -and [IO.File]::ReadAllText($reg.path) -cne $reg.raw) { throw 'Registry changed during repair' }
      $reg.written = $true
      [IO.File]::WriteAllText($reg.path, $reg.next)
      if ([IO.File]::ReadAllText($reg.path) -cne $reg.next) { throw 'Registry verification failed' }
    }
  } catch {
    $failure = $_
    if ($installed) { Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction Continue }
    foreach ($dir in $moved) { Move-Item -LiteralPath $dir.backup -Destination $dir.old -ErrorAction Continue }
    foreach ($reg in $registries | Where-Object { $_.written }) {
      try {
        if ($null -eq $reg.raw) { Remove-Item -LiteralPath $reg.path -Force -ErrorAction SilentlyContinue }
        else { [IO.File]::WriteAllText($reg.path, $reg.raw) }
      } catch { Write-Warning $_.Exception.Message }
    }
    throw $failure
  } finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction Continue }
  }
  foreach ($dir in $moved) { Remove-Item -LiteralPath $dir.backup -Recurse -Force -ErrorAction Continue }
  @{ok = $true; removed = $moved.Count}
}

if ($MyInvocation.InvocationName -ne '.') {
  $ErrorActionPreference = 'Stop'
  try {
    $sourcePath = (Resolve-Path -LiteralPath $Src).Path
    Install-LifeBridge $sourcePath 'C:\Program Files\Common Files\Adobe\UXP' $UserRoot | Out-Null
    exit 0
  } catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    if ($_.Exception.Message -eq 'PS_RUNNING') { exit 2 }
    exit 1
  }
}
