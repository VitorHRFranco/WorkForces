# Limpeza dos agentes de brinquedo do e2e no Windows (#79). Nunca toca nas janelas ou processos de agentes reais.
#
# 1. A ponte de cada agente de brinquedo ainda vivo: o pai do `agente-*.cmd`, só se for mesmo a ponte (node.exe com
#    "claude --agent-id" e nascido antes do cmd: um PID reaproveitado de outro programa não serve).
# 2. No modo quieto, as janelas que o app anotou em -TitlesFile, pelo título exato. Cada uma é esperada por até 5 s (pode
#    não ter aberto ainda), a ponte dela (o --agent-id começa com os 8 caracteres do fim do título) é encerrada e a janela,
#    que conforme a configuração do Windows Terminal fica aberta depois disso, recebe WM_CLOSE. Se o Terminal estiver
#    configurado para pôr janelas novas numa existente, a janela pode ser da pessoa: aí só os processos saem.
param([string] $TitlesFile)

function Stop-Tree([int] $processId) { taskkill /T /F /PID $processId 2>$null | Out-Null }

$all = @(Get-CimInstance Win32_Process)
$all | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -like '*\wf-e2e-*\agente-*.cmd*' } | ForEach-Object {
  $agent = $_
  $bridge = $all | Where-Object { $_.ProcessId -eq $agent.ParentProcessId } | Select-Object -First 1
  if ($bridge -and $bridge.Name -eq 'node.exe' -and $bridge.CommandLine -like '* claude --agent-id *' -and $bridge.CreationDate -le $agent.CreationDate) {
    Stop-Tree $bridge.ProcessId
  }
}

if (-not $TitlesFile -or -not (Test-Path -LiteralPath $TitlesFile)) { return }
$titles = @(Get-Content -LiteralPath $TitlesFile -Encoding UTF8 | Where-Object { $_ -ne '' } | Select-Object -Unique)
Remove-Item -LiteralPath $TitlesFile -ErrorAction SilentlyContinue
if ($titles.Count -eq 0) { return }

$settings = Join-Path $env:LOCALAPPDATA 'Packages\Microsoft.WindowsTerminal_8wekyb3d8bbwe\LocalState\settings.json'
$attaches = (Test-Path -LiteralPath $settings) -and ((Get-Content -Raw -LiteralPath $settings) -match '"windowingBehavior"\s*:\s*"use(Any)?Existing"')

Add-Type -Namespace WfE2e -Name U -MemberDefinition @'
public delegate bool EnumProc(System.IntPtr h, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);
'@

function Find-Windows([string] $title) {
  $found = New-Object System.Collections.Generic.List[System.IntPtr]
  [void][WfE2e.U]::EnumWindows({ param($h, $l)
    $sb = New-Object System.Text.StringBuilder 512
    [void][WfE2e.U]::GetWindowText($h, $sb, 512)
    if ($sb.ToString() -ceq $title) { $found.Add($h) }
    $true }, [System.IntPtr]::Zero)
  return , $found
}

foreach ($title in $titles) {
  $deadline = (Get-Date).AddSeconds(5)
  do { $windows = Find-Windows $title; if ($windows.Count -gt 0) { break }; Start-Sleep -Milliseconds 200 } while ((Get-Date) -lt $deadline)
  $id8 = ($title -split ' ')[-1]
  if ($id8 -match '^[0-9a-f]{8}$') {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "* claude --agent-id $id8*" } | ForEach-Object { Stop-Tree $_.ProcessId }
  }
  if ($attaches) { continue }
  foreach ($h in $windows) { [void][WfE2e.U]::PostMessage($h, 0x10, [System.IntPtr]::Zero, [System.IntPtr]::Zero) }  # WM_CLOSE
}
