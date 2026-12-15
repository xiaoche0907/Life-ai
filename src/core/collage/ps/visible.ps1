function Restore-LayoutPhotoshop {
 if (-not ('OrangeBoardWindow' -as [type])){
  Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class OrangeBoardWindow {[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int flag);}'
 }
 $instances=@(Get-Process -Name Photoshop -ErrorAction SilentlyContinue | Where-Object MainWindowHandle)
 if ($instances.Count -eq 1 -and [OrangeBoardWindow]::IsIconic($instances[0].MainWindowHandle)){
  $handle=$instances[0].MainWindowHandle
  [void][OrangeBoardWindow]::ShowWindowAsync($handle,4)
  Start-Sleep -Milliseconds 480
  return $handle
 }
 return [IntPtr]::Zero
}
