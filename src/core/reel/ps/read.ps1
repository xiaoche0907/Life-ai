$ErrorActionPreference='Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
  $p=[Runtime.InteropServices.Marshal]::GetActiveObject('Photoshop.Application')
} catch {
  [Console]::Write('ERR:offline')
  exit 0
}
try {
  if($env:BOARD_PNG){
    . (Join-Path $PSScriptRoot 'visible.ps1')
    $null=Restore-LayoutPhotoshop
  }
  $script=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'snapshot.jsx'),[Text.Encoding]::UTF8)
  $path=ConvertTo-Json -InputObject ([string]$env:BOARD_PNG).Replace('\','/') -Compress
  $script=$script.Replace('__INPUT__',$env:BOARD_INPUT).Replace('__PNG__',$path)
  [Console]::Write([string]$p.DoJavaScript($script))
} catch {
  [Console]::Write('ERR:busy')
}
