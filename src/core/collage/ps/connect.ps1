$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
function Get-BoardApplication {
 try {return [Runtime.InteropServices.Marshal]::GetActiveObject('Photoshop.Application')}
 catch {return $null}
}
function Find-BoardPhotoshop {
 $base=Join-Path $env:ProgramFiles 'Adobe'
 $installed=@(Get-ChildItem -LiteralPath $base -Directory -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match '^Adobe Photoshop \d{4}$' } | Sort-Object Name -Descending)
 foreach($folder in $installed) {
  $path=Join-Path $folder.FullName 'Photoshop.exe'
  if(Test-Path -LiteralPath $path -PathType Leaf){return $path}
 }
 $registry='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Photoshop.exe'
 if(Test-Path -LiteralPath $registry){
  $loc=(Get-Item -LiteralPath $registry).GetValue('').Trim('"')
  if($loc -and (Split-Path -Leaf $loc) -eq 'Photoshop.exe' -and (Test-Path -LiteralPath $loc -PathType Leaf)){return $loc}
 }
 $beta=Join-Path $base 'Adobe Photoshop (Beta)\Photoshop.exe'
 if(Test-Path -LiteralPath $beta -PathType Leaf){return $beta}
}
if ($env:BOARD_ACTION -eq 'locate'){[Console]::Write((Find-BoardPhotoshop));exit 0}
try{
 $ps=Get-BoardApplication
 if(!$ps -and $env:BOARD_ACTION -eq 'connect' -and !(Get-Process Photoshop -ErrorAction SilentlyContinue)){
  $exe=Find-BoardPhotoshop
  if(!$exe){[Console]::Write('MISSING');exit 0}
  Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe)
 }
 if(!$ps){[Console]::Write('WAIT');exit 0}
 . (Join-Path $PSScriptRoot 'visible.ps1')
 $null=Restore-LayoutPhotoshop
 if($env:BOARD_ACTION -eq 'focus') {
  $null=$ps.DoJavaScript('app.bringToFront(); "ready";')
  $procs=@(Get-Process Photoshop -ErrorAction SilentlyContinue | Where-Object MainWindowHandle)
  if($procs.Count -eq 1){
   $hostShell=New-Object -ComObject WScript.Shell
   $null=$hostShell.AppActivate($procs[0].Id)
  }
 }
 [Console]::Write('OK')
}catch{[Console]::Write('BUSY')}
