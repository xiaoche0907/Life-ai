$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
try {
  $ps=[Runtime.InteropServices.Marshal]::GetActiveObject('Photoshop.Application')
} catch {
  [Console]::Write('ERR:OFFLINE')
  exit 0
}
try {
  $source=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'photoshop.jsx'),[Text.Encoding]::UTF8)
  $dest=ConvertTo-Json -InputObject ([string]$env:OC_PNG).Replace('\','/') -Compress
  $source=$source.Replace('__DOC__',$env:OC_DOC).Replace('__LAYER__',$env:OC_LAYER).Replace('__MODE__',$env:OC_MODE).Replace('__PATH__',$dest)
  [Console]::Write([string]$ps.DoJavaScript($source))
} catch {
  [Console]::Write('ERR:BUSY')
}
