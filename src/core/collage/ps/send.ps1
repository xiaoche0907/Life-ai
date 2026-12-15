$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
try{$p=[Runtime.InteropServices.Marshal]::GetActiveObject('Photoshop.Application')}
catch{[Console]::Write('FAIL|OFFLINE');exit 0}
try{
 if($env:BOARD_RESTORE -eq '1'){
  . (Join-Path $PSScriptRoot 'visible.ps1')
  $null=Restore-LayoutPhotoshop
 }
 $source=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'transfer.jsx'),[Text.Encoding]::UTF8)
 $inputJson=[IO.File]::ReadAllText($env:BOARD_PLAN,[Text.Encoding]::UTF8)
 [Console]::Write([string]$p.DoJavaScript($source.Replace('__REQUEST__',$inputJson)))
}catch{[Console]::Write('FAIL|Photoshop is busy.')}

