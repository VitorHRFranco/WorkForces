# Encerra as pontes que rodam um agente de brinquedo do e2e (e a árvore delas) e fecha a janela de cada uma.
# A janela é do Windows Terminal (aberta pelo wt, ou pelo console padrão quando é ele) e, conforme a configuração dele,
# fica aberta depois que o processo morre: ela é achada pelo título, que termina com os 8 primeiros caracteres do id do
# agente. As outras janelas do terminal ficam (#79).
$all = Get-CimInstance Win32_Process
$ids = @()
$all | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -like '*\wf-e2e-*\agente-*.cmd*' } | ForEach-Object {
  $bridge = $all | Where-Object ProcessId -eq $_.ParentProcessId
  if ($bridge -and $bridge.CommandLine -match '--agent-id\s+"?([0-9a-f]{8})') { $ids += $Matches[1] }
  taskkill /T /F /PID $_.ParentProcessId | Out-Null
}
if ($ids.Count -eq 0) { return }
Add-Type -Namespace WfE2e -Name U -MemberDefinition @'
public delegate bool EnumProc(System.IntPtr h, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);
'@
$windows = New-Object System.Collections.Generic.List[System.IntPtr]
$titles = @{}
[void][WfE2e.U]::EnumWindows({ param($h, $l)
  $sb = New-Object System.Text.StringBuilder 256
  [void][WfE2e.U]::GetWindowText($h, $sb, 256)
  $windows.Add($h); $titles[$h] = $sb.ToString(); $true }, [System.IntPtr]::Zero)
foreach ($h in $windows) {
  $title = $titles[$h]
  if (-not $title.StartsWith('WorkForces ')) { continue }
  foreach ($id in $ids) {
    if ($title.EndsWith(" $id")) { [void][WfE2e.U]::PostMessage($h, 0x10, [System.IntPtr]::Zero, [System.IntPtr]::Zero) }  # WM_CLOSE
  }
}
