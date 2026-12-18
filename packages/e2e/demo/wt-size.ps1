# Muda o tamanho da janela do Windows Terminal de um agente aberto pela gravação (o terminal do agente segue a janela), sem
# pegar o foco, e minimiza de novo. Só para as cenas do README: o app abre a janela minimizada, com 120 colunas, e a letra
# fica pequena demais no GIF. Uso: pwsh -File wt-size.ps1 -Title "WorkForces · loja" -Width 700 -Height 520
param([Parameter(Mandatory)][string]$Title, [int]$Width = 700, [int]$Height = 520)
$ErrorActionPreference = "Stop"
Add-Type -Namespace WfDemo -Name W -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
public struct RECT { public int Left, Top, Right, Bottom; }
'@
$window = Get-Process WindowsTerminal -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle.StartsWith($Title) } | Select-Object -First 1
if (-not $window) {
  # A janela principal do processo pode ser outra: procura entre todas as janelas de nível superior.
  Add-Type -AssemblyName UIAutomationClient
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $found = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition) |
    Where-Object { $_.Current.Name.StartsWith($Title) } | Select-Object -First 1
  if (-not $found) { throw "não achei a janela '$Title'" }
  $handle = [IntPtr]$found.Current.NativeWindowHandle
} else {
  $handle = $window.MainWindowHandle
}
$SW_SHOWNOACTIVATE = 4; $SW_SHOWMINNOACTIVE = 7
$SWP_NOMOVE = 0x2; $SWP_NOZORDER = 0x4; $SWP_NOACTIVATE = 0x10
[WfDemo.W]::ShowWindow($handle, $SW_SHOWNOACTIVATE) | Out-Null
[WfDemo.W]::SetWindowPos($handle, [IntPtr]::Zero, 0, 0, $Width, $Height, $SWP_NOMOVE -bor $SWP_NOZORDER -bor $SWP_NOACTIVATE) | Out-Null
Start-Sleep -Milliseconds 800
[WfDemo.W]::ShowWindow($handle, $SW_SHOWMINNOACTIVE) | Out-Null
