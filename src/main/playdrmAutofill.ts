import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { app } from 'electron';

export type PlayDrmAutoFillStatus = 'filled' | 'activated' | 'failed' | 'skipped';

export interface PlayDrmAutoFillOptions {
  workId: string;
  startupExePath: string;
  startupPid?: number;
  serialKey: string;
  onStatus?: (status: PlayDrmAutoFillStatus, detail?: string) => void;
}

const activeAutoFillWorks = new Set<string>();

/**
 * Formats a 16-char PlayDRM license key into 4x4 segments plus hyphenated full form.
 */
function normalizePlayDrmKey(raw: string): { full: string; segments: string[] } | null {
  const compact = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (compact.length < 12) return null;
  if (compact.length === 16) {
    const segs = [
      compact.slice(0, 4),
      compact.slice(4, 8),
      compact.slice(8, 12),
      compact.slice(12, 16)
    ];
    return { full: segs.join('-'), segments: segs };
  }
  const parts = raw
    .trim()
    .toUpperCase()
    .split(/[\s-]+/)
    .filter(Boolean);
  return { full: raw.trim().toUpperCase(), segments: parts.length > 0 ? parts : [compact] };
}

function appendSafeDiagLog(workId: string, line: string): void {
  try {
    const logPath = path.join(app.getPath('userData'), 'playdrm-autofill.log');
    const stamp = new Date().toISOString();
    fs.appendFileSync(logPath, `[${stamp}] [${workId}] ${line}\n`, 'utf8');
  } catch {
    // ignore log errors
  }
}

/**
 * Pure-ASCII PowerShell (Windows UI Automation) helper script — ZERO mouse coordinates!
 * - Brings PlayDRM window reliably to foreground and strictly verifies GetForegroundWindow() == HWND
 *   before sending any keystroke (so it NEVER touches DLbox or any other window).
 * - Focuses the first license input via UIA SetFocus / Tab, pastes with Ctrl+V (IME-safe),
 *   verifies the filled length, and submits via UIA InvokePattern / Enter.
 * - Never logs or echoes any license key characters.
 */
const PLAYDRM_UIA_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Helper {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
  public const uint SWP_NOMOVE = 0x0002;
  public const uint SWP_NOSIZE = 0x0001;
  public const uint SWP_SHOWWINDOW = 0x0040;
}
"@

$RE_WIN_TITLE = 'PlayDRM|\u30e9\u30a4\u30bb\u30f3\u30b9|\u8a8d\u8a3c|License|Authoriz'
$RE_AUTH_BTN = '\u8a8d\u8a3c|\u8ba4\u8bc1|\u78ba\u8a8d|\u786e\u8ba4|Authorize|Activate|Submit|^OK$'
$RE_CLOSE_BTN = '\u9589\u3058\u308b|\u5173\u95ed|\u30ad\u30e3\u30f3\u30bb\u30eb|Close|Cancel'
$RE_ERR_TEXT = '\u5931\u6557|\u5931\u8d25|Failed|Error|\u30a8\u30e9\u30fc|\u901a\u4fe1|\u4e0a\u9650|\u7121\u52b9|Invalid|Cannot|\u3067\u304d\u307e\u305b\u3093'

$targetExe = ($env:DLBOX_PD_EXE + '').Trim().ToLowerInvariant()
$targetPid = 0
[void][int]::TryParse(($env:DLBOX_PD_PID + ''), [ref]$targetPid)
$fullKey = ($env:DLBOX_PD_KEY + '').Trim()
$segRaw = ($env:DLBOX_PD_SEGS + '').Trim()
$segments = @()
if ($segRaw) { $segments = $segRaw.Split('|') }
$compactTarget = ($fullKey -replace '[^A-Za-z0-9]', '').ToUpperInvariant()

if (-not $fullKey -or -not $targetExe) {
  Write-Output 'DLBOX_STATUS:SKIPPED:missing_input'
  exit 0
}

function Bring-WindowToFront([IntPtr]$hwnd) {
  if ($hwnd -eq [IntPtr]::Zero) { return $false }
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    $fg = [Win32Helper]::GetForegroundWindow()
    if ($fg -eq $hwnd) { return $true }
    $dummyPid = [uint32]0
    $fgTid = [Win32Helper]::GetWindowThreadProcessId($fg, [ref]$dummyPid)
    $targetTid = [Win32Helper]::GetWindowThreadProcessId($hwnd, [ref]$dummyPid)
    $curTid = [Win32Helper]::GetCurrentThreadId()
    $attachedFg = $false
    $attachedTarget = $false
    try {
      if ($fgTid -ne 0 -and $fgTid -ne $curTid) {
        $attachedFg = [Win32Helper]::AttachThreadInput($curTid, $fgTid, $true)
      }
      if ($targetTid -ne 0 -and $targetTid -ne $curTid) {
        $attachedTarget = [Win32Helper]::AttachThreadInput($curTid, $targetTid, $true)
      }
      [Win32Helper]::ShowWindow($hwnd, 9) | Out-Null
      $flags = [Win32Helper]::SWP_NOMOVE -bor [Win32Helper]::SWP_NOSIZE -bor [Win32Helper]::SWP_SHOWWINDOW
      [Win32Helper]::SetWindowPos($hwnd, [Win32Helper]::HWND_TOPMOST, 0, 0, 0, 0, $flags) | Out-Null
      [Win32Helper]::BringWindowToTop($hwnd) | Out-Null
      [Win32Helper]::SetForegroundWindow($hwnd) | Out-Null
      [Win32Helper]::SetWindowPos($hwnd, [Win32Helper]::HWND_NOTOPMOST, 0, 0, 0, 0, $flags) | Out-Null
    } finally {
      if ($attachedTarget) { [Win32Helper]::AttachThreadInput($curTid, $targetTid, $false) | Out-Null }
      if ($attachedFg) { [Win32Helper]::AttachThreadInput($curTid, $fgTid, $false) | Out-Null }
    }
    Start-Sleep -Milliseconds 120
    if ([Win32Helper]::GetForegroundWindow() -eq $hwnd) { return $true }
  }
  return ([Win32Helper]::GetForegroundWindow() -eq $hwnd)
}

function Send-Keys-If-Foreground([IntPtr]$hwnd, [string]$keys) {
  if ([Win32Helper]::GetForegroundWindow() -ne $hwnd) {
    if (-not (Bring-WindowToFront $hwnd)) { return $false }
  }
  if ([Win32Helper]::GetForegroundWindow() -ne $hwnd) { return $false }
  [System.Windows.Forms.SendKeys]::SendWait($keys)
  return $true
}

function Get-TargetPids {
  $pids = New-Object System.Collections.Generic.HashSet[int]
  if ($targetPid -gt 0) {
    $p = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($p) { [void]$pids.Add($targetPid) }
  }
  $baseName = [System.IO.Path]::GetFileNameWithoutExtension($targetExe)
  foreach ($proc in (Get-Process -Name $baseName -ErrorAction SilentlyContinue)) {
    try {
      $exePath = $proc.MainModule.FileName
      if ($exePath -and $exePath.Trim().ToLowerInvariant() -eq $targetExe) {
        [void]$pids.Add($proc.Id)
      }
    } catch {}
  }
  if ($pids.Count -gt 0) {
    try {
      $wmiProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
      foreach ($wp in $wmiProcs) {
        if ($pids.Contains([int]$wp.ParentProcessId)) {
          [void]$pids.Add([int]$wp.ProcessId)
        }
      }
    } catch {}
  }
  return $pids
}

function Find-PlayDrmWindow([System.Collections.Generic.HashSet[int]]$pids) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  if (-not $root) { return $null }
  $winCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Window
  )
  $wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)
  $fallbackByTitle = $null
  foreach ($w in $wins) {
    try {
      $pidVal = [int]$w.Current.ProcessId
      $name = ($w.Current.Name + '').Trim()
      if (($pids.Count -gt 0 -and $pids.Contains($pidVal)) -and ($name -match $RE_WIN_TITLE -or $name -eq '')) {
        return $w
      }
      if (-not $fallbackByTitle -and $name -eq 'PlayDRM') {
        $fallbackByTitle = $w
      }
    } catch {}
  }
  return $fallbackByTitle
}

function Get-EditableInputs($win) {
  $editCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Edit
  )
  $allEdits = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $editCond)
  $list = @()
  foreach ($el in $allEdits) {
    try {
      if (-not $el.Current.IsEnabled) { continue }
      if ($el.Current.IsOffscreen) { continue }
      $vp = $null
      if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
        if ($vp.Current.IsReadOnly) { continue }
      }
      $rect = $el.Current.BoundingRectangle
      if ($rect.Width -lt 16 -or $rect.Height -lt 10) { continue }
      $list += [PSCustomObject]@{ Element = $el; X = $rect.X; Y = $rect.Y; Row = [math]::Round($rect.Y / 20) }
    } catch {}
  }
  $sorted = @($list | Sort-Object -Property Row, X)
  if ($sorted.Count -gt 4) {
    $grouped = $sorted | Group-Object -Property Row
    foreach ($g in $grouped) {
      if ($g.Count -eq 4) {
        return @($g.Group | Sort-Object -Property X)
      }
    }
  }
  return $sorted
}

function Find-AuthButton($win) {
  $btnCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button
  )
  $allBtns = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
  foreach ($b in $allBtns) {
    try {
      if (-not $b.Current.IsEnabled) { continue }
      if ($b.Current.IsOffscreen) { continue }
      $bn = ($b.Current.Name + '').Trim()
      if ($bn -match $RE_CLOSE_BTN) { continue }
      if ($bn -match $RE_AUTH_BTN) {
        return $b
      }
    } catch {}
  }
  $allDesc = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($el in $allDesc) {
    try {
      if (-not $el.Current.IsEnabled) { continue }
      if ($el.Current.IsOffscreen) { continue }
      $ct = $el.Current.ControlType.ProgrammaticName
      if ($ct -ne 'ControlType.Hyperlink' -and $ct -ne 'ControlType.Custom' -and $ct -ne 'ControlType.Pane') { continue }
      $en = ($el.Current.Name + '').Trim()
      if ($en -and $en -notmatch $RE_CLOSE_BTN -and $en -match $RE_AUTH_BTN) {
        return $el
      }
    } catch {}
  }
  return $null
}

function Read-CombinedValues($edits) {
  $sb = New-Object System.Text.StringBuilder
  foreach ($item in $edits) {
    try {
      $vp = $null
      if ($item.Element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
        [void]$sb.Append(($vp.Current.Value + ''))
      }
    } catch {}
  }
  return (($sb.ToString()) -replace '[^A-Za-z0-9]', '').ToUpperInvariant()
}

function Is-ElementFocused($el) {
  try {
    $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
    if ($focused -and [System.Windows.Automation.Automation]::Compare($focused, $el)) {
      return $true
    }
  } catch {}
  return $false
}

function Focus-First-Input-NoMouse([IntPtr]$hwnd, $firstEl) {
  if (-not (Bring-WindowToFront $hwnd)) { return $false }
  # 1) Direct UIA focus (zero mouse movement)
  try { $firstEl.SetFocus() } catch {}
  Start-Sleep -Milliseconds 80
  if (Is-ElementFocused $firstEl) { return $true }

  # 2) Tab navigation inside PlayDRM window until focused lands on first Edit box
  for ($t = 0; $t -lt 6; $t++) {
    if (-not (Send-Keys-If-Foreground $hwnd '{TAB}')) { return $false }
    Start-Sleep -Milliseconds 80
    if (Is-ElementFocused $firstEl) { return $true }
    try {
      $cur = [System.Windows.Automation.AutomationElement]::FocusedElement
      if ($cur -and $cur.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit) {
        return $true
      }
    } catch {}
  }
  return ([Win32Helper]::GetForegroundWindow() -eq $hwnd)
}

function Has-AuthErrorText($win) {
  $txtCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Text
  )
  $allTxt = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $txtCond)
  foreach ($t in $allTxt) {
    try {
      $s = ($t.Current.Name + '')
      if ($s -match $RE_ERR_TEXT) {
        return $s.Trim()
      }
    } catch {}
  }
  return ''
}

$deadline = [DateTime]::UtcNow.AddSeconds(18)
$seenProcess = $false
$targetWin = $null
$edits = @()
$authBtn = $null
$firstWinSeenAt = $null

while ([DateTime]::UtcNow -lt $deadline) {
  $pids = Get-TargetPids
  if ($pids.Count -gt 0) {
    $seenProcess = $true
  } elseif ($seenProcess) {
    Write-Output 'DLBOX_STATUS:SKIPPED:already_authorized'
    exit 0
  }

  $w = Find-PlayDrmWindow $pids
  if ($w) {
    $seenProcess = $true
    if (-not $firstWinSeenAt) { $firstWinSeenAt = [DateTime]::UtcNow }
    $targetWin = $w
    $edits = @(Get-EditableInputs $w)
    $authBtn = Find-AuthButton $w
    if ($edits.Count -gt 0 -and $authBtn) {
      break
    }
    if ($edits.Count -eq 4 -and ([DateTime]::UtcNow - $firstWinSeenAt).TotalSeconds -ge 2.0) {
      break
    }
  }
  Start-Sleep -Milliseconds 250
}

if (-not $targetWin -or $edits.Count -eq 0) {
  if ($targetWin) {
    try {
      $dc = $targetWin.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition).Count
      Write-Output ("DLBOX_DEBUG:win_no_edits class=" + $targetWin.Current.ClassName + " desc=" + $dc)
    } catch {}
  }
  Write-Output 'DLBOX_STATUS:SKIPPED:no_auth_prompt'
  exit 0
}

$hwnd = [IntPtr]::Zero
try { $hwnd = [IntPtr]$targetWin.Current.NativeWindowHandle } catch {}
$isFront = Bring-WindowToFront $hwnd

Write-Output ("DLBOX_DEBUG:found edits=" + $edits.Count + " hasBtn=" + ([bool]$authBtn) + " front=" + $isFront)

# Ensure clipboard holds the full 16-char key
try { [System.Windows.Forms.Clipboard]::SetText($fullKey) } catch {}
Start-Sleep -Milliseconds 40

$filledVal = ''

# 1) Keyboard-only path: bring PlayDRM to foreground, focus 1st box (SetFocus / Tab), Ctrl+V
if (Focus-First-Input-NoMouse $hwnd $edits[0].Element) {
  if (Send-Keys-If-Foreground $hwnd '^v') {
    Start-Sleep -Milliseconds 220
    $filledVal = Read-CombinedValues $edits
  }

  # 2) If single Ctrl+V didn't auto-split into all 4 boxes, fill box-by-box using SetFocus + Ctrl+V
  if ($filledVal -ne $compactTarget -and $edits.Count -eq $segments.Count -and $segments.Count -gt 1) {
    for ($i = 0; $i -lt $edits.Count; $i++) {
      try { [System.Windows.Forms.Clipboard]::SetText($segments[$i]) } catch {}
      Start-Sleep -Milliseconds 30
      try { $edits[$i].Element.SetFocus() } catch {}
      Start-Sleep -Milliseconds 60
      [void](Send-Keys-If-Foreground $hwnd '^a')
      Start-Sleep -Milliseconds 30
      [void](Send-Keys-If-Foreground $hwnd '^v')
      Start-Sleep -Milliseconds 120
    }
    try { [System.Windows.Forms.Clipboard]::SetText($fullKey) } catch {}
    Start-Sleep -Milliseconds 120
    $filledVal = Read-CombinedValues $edits
  }
}

# 3) Pure UIA ValuePattern fallback (zero focus needed)
if ($filledVal -ne $compactTarget) {
  if ($edits.Count -eq $segments.Count -and $segments.Count -gt 1) {
    for ($i = 0; $i -lt $edits.Count; $i++) {
      try {
        $vp = $null
        if ($edits[$i].Element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
          $vp.SetValue($segments[$i])
        }
      } catch {}
    }
  } elseif ($edits.Count -eq 1) {
    try {
      $vp = $null
      if ($edits[0].Element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
        $vp.SetValue($fullKey)
      }
    } catch {}
  }
  Start-Sleep -Milliseconds 120
  $filledVal = Read-CombinedValues $edits
}

Write-Output ("DLBOX_DEBUG:after_fill len=" + $filledVal.Length + " match=" + ($filledVal -eq $compactTarget))

if ($filledVal -ne $compactTarget -and $filledVal.Length -lt 12) {
  Write-Output 'DLBOX_STATUS:FAILED:fill_verify_failed'
  exit 0
}

# Submit without mouse coordinates: InvokePattern -> Enter -> Tab+Enter
$freshBtn = Find-AuthButton $targetWin
if ($freshBtn) { $authBtn = $freshBtn }

$submitted = $false
if ($authBtn) {
  try {
    $inv = $null
    if ($authBtn.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$inv)) {
      $inv.Invoke()
      $submitted = $true
    }
  } catch {}

  if (-not $submitted) {
    try {
      $authBtn.SetFocus()
      Start-Sleep -Milliseconds 70
      $submitted = Send-Keys-If-Foreground $hwnd '{ENTER}'
    } catch {}
  }
}

if (-not $submitted) {
  $submitted = Send-Keys-If-Foreground $hwnd '{ENTER}'
}

Write-Output ("DLBOX_DEBUG:submitted=" + $submitted)
Write-Output 'DLBOX_STATUS:FILLED'

$obsDeadline = [DateTime]::UtcNow.AddSeconds(15)
Start-Sleep -Milliseconds 700
while ([DateTime]::UtcNow -lt $obsDeadline) {
  $pids = Get-TargetPids
  $w = Find-PlayDrmWindow $pids
  if (-not $w) {
    Write-Output 'DLBOX_STATUS:ACTIVATED'
    exit 0
  }
  $errTxt = Has-AuthErrorText $w
  if ($errTxt) {
    Write-Output ('DLBOX_STATUS:FAILED:' + ($errTxt -replace '[\r\n]+', ' '))
    exit 0
  }
  Start-Sleep -Milliseconds 400
}

Write-Output 'DLBOX_STATUS:SKIPPED:observe_timeout'
exit 0
`;

export function startPlayDrmAutoActivate(opts: PlayDrmAutoFillOptions): boolean {
  if (process.platform !== 'win32') return false;
  const id = opts.workId.toUpperCase();
  if (activeAutoFillWorks.has(id)) return false;

  const normalized = normalizePlayDrmKey(opts.serialKey);
  if (!normalized) return false;
  if (!opts.startupExePath) return false;

  activeAutoFillWorks.add(id);
  appendSafeDiagLog(id, `start exe=${path.basename(opts.startupExePath)} pid=${opts.startupPid || 0} segs=${normalized.segments.length}`);

  try {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-Command', '-'],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          DLBOX_PD_EXE: path.normalize(opts.startupExePath),
          DLBOX_PD_PID: opts.startupPid ? String(opts.startupPid) : '',
          DLBOX_PD_KEY: normalized.full,
          DLBOX_PD_SEGS: normalized.segments.join('|')
        }
      }
    );

    let buffer = '';
    let finalEmitted = false;
    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('DLBOX_DEBUG:')) {
        const msg = trimmed.slice('DLBOX_DEBUG:'.length);
        console.log('[playdrm-autofill]', id, msg);
        appendSafeDiagLog(id, `debug ${msg}`);
        return;
      }
      if (!trimmed.startsWith('DLBOX_STATUS:')) return;
      const rest = trimmed.slice('DLBOX_STATUS:'.length);
      const sepIdx = rest.indexOf(':');
      const code = (sepIdx >= 0 ? rest.slice(0, sepIdx) : rest).toUpperCase();
      const detail = sepIdx >= 0 ? rest.slice(sepIdx + 1).trim() : '';
      appendSafeDiagLog(id, `status=${code}${detail ? ' detail=' + detail : ''}`);

      if (code === 'FILLED') {
        opts.onStatus?.('filled', detail);
      } else if (code === 'ACTIVATED') {
        finalEmitted = true;
        opts.onStatus?.('activated', detail);
      } else if (code === 'FAILED') {
        finalEmitted = true;
        opts.onStatus?.('failed', detail);
      } else if (code === 'SKIPPED') {
        finalEmitted = true;
        opts.onStatus?.('skipped', detail);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let nl = buffer.indexOf('\n');
      while (nl >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        handleLine(line);
        nl = buffer.indexOf('\n');
      }
    });

    const cleanup = () => {
      activeAutoFillWorks.delete(id);
      if (buffer.trim()) {
        handleLine(buffer);
        buffer = '';
      }
      if (!finalEmitted) {
        opts.onStatus?.('skipped');
      }
    };

    child.once('error', cleanup);
    child.once('exit', cleanup);

    const killer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
    }, 45000);
    child.once('exit', () => clearTimeout(killer));

    child.stdin?.write(PLAYDRM_UIA_SCRIPT, 'ascii');
    child.stdin?.end();
    return true;
  } catch {
    activeAutoFillWorks.delete(id);
    return false;
  }
}
