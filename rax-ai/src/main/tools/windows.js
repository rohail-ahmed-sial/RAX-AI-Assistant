'use strict';
// Controls for the laptop itself: apps, sound, brightness, power, typing.
const os = require('os');
const { powershell } = require('../powershell');

const APPS = {
  chrome: 'chrome', 'google chrome': 'chrome', edge: 'msedge', 'microsoft edge': 'msedge', firefox: 'firefox', brave: 'brave',
  notepad: 'notepad', calculator: 'calc', calc: 'calc', paint: 'mspaint', word: 'winword', 'microsoft word': 'winword',
  excel: 'excel', powerpoint: 'powerpnt', 'power point': 'powerpnt', outlook: 'outlook', 'vs code': '=visual studio code', vscode: '=visual studio code',
  explorer: 'explorer', 'file explorer': 'explorer', files: 'explorer', 'my computer': 'explorer', cmd: 'cmd', 'command prompt': 'cmd',
  terminal: 'wt', powershell: 'powershell', 'task manager': 'taskmgr', settings: 'ms-settings:', camera: 'microsoft.windows.camera:',
  'control panel': 'control', store: 'ms-windows-store:', 'microsoft store': 'ms-windows-store:', photos: 'ms-photos:', clock: 'ms-clock:',
};
const SITES = {
  youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com', facebook: 'https://www.facebook.com',
  instagram: 'https://www.instagram.com', github: 'https://github.com', linkedin: 'https://www.linkedin.com', twitter: 'https://x.com', x: 'https://x.com',
  chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', gemini: 'https://gemini.google.com', netflix: 'https://www.netflix.com', daraz: 'https://www.daraz.pk',
  'google drive': 'https://drive.google.com', drive: 'https://drive.google.com', 'google maps': 'https://www.google.com/maps', maps: 'https://www.google.com/maps',
  'google classroom': 'https://classroom.google.com', reddit: 'https://www.reddit.com', tiktok: 'https://www.tiktok.com', wikipedia: 'https://www.wikipedia.org', canva: 'https://www.canva.com',
};
const SEARCH = {
  google: 'https://www.google.com/search?q=', youtube: 'https://www.youtube.com/results?search_query=', maps: 'https://www.google.com/maps/search/',
  amazon: 'https://www.amazon.com/s?k=', daraz: 'https://www.daraz.pk/catalog/?q=', github: 'https://github.com/search?q=', wikipedia: 'https://en.wikipedia.org/w/index.php?search=',
};

// Sets the master volume exactly, through Windows' own audio interface.
const AUDIO_CS = `
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int a(); int b(); int c(); int d();
  int SetMasterVolumeLevelScalar(float level, ref Guid ctx); int e();
  int GetMasterVolumeLevelScalar(out float level);
  int f(); int g(); int h(); int i();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
  int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom { }
public static class RaxAudio {
  static IAudioEndpointVolume Vol() {
    IMMDevice dev; object o; var id = typeof(IAudioEndpointVolume).GUID;
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
    Marshal.ThrowExceptionForHR(dev.Activate(ref id, 23, IntPtr.Zero, out o));
    return (IAudioEndpointVolume)o;
  }
  public static int Get() { float v; Marshal.ThrowExceptionForHR(Vol().GetMasterVolumeLevelScalar(out v)); return (int)Math.Round(v * 100); }
  public static void Set(int pct) { var g = Guid.Empty; Marshal.ThrowExceptionForHR(Vol().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, ref g)); }
  public static void Mute(bool m) { var g = Guid.Empty; Marshal.ThrowExceptionForHR(Vol().SetMute(m, ref g)); }
}`;
const WITH_AUDIO = `Add-Type -TypeDefinition @'\n${AUDIO_CS}\n'@\n`;

const RADIO = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioAccessStatus,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
$radio = (Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])) | ? { $_.Kind -eq $a.kind } | Select-Object -First 1
if (-not $radio) { throw "This laptop has no $($a.kind) radio." }
Await ($radio.SetStateAsync($a.state)) ([Windows.Devices.Radios.RadioAccessStatus])`;

const mediaKey = (code) => powershell('(New-Object -ComObject WScript.Shell).SendKeys([string][char][int]$a.code)', { code });
const theme = (light) => powershell("$k='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'; Set-ItemProperty $k AppsUseLightTheme ([int]$a.v); Set-ItemProperty $k SystemUsesLightTheme ([int]$a.v)", { v: light ? 1 : 0 });
const brightness = (value, relative) => powershell(`
$now = (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness
$v = if ($a.relative) { [int]$now + [int]$a.value } else { [int]$a.value }
$v = [Math]::Max(0, [Math]::Min(100, $v))
Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$v } | Out-Null }
$v`, { value, relative: Boolean(relative) }).catch(() => { throw new Error('This screen does not let Windows change its brightness. That is normal for external monitors.'); });

const num = (v, fallback) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? fallback : Math.round(Number(v)));

const CONTROL = {
  volume_set: async (v) => { const n = Math.max(0, Math.min(100, num(v, 50))); await powershell(`${WITH_AUDIO}[RaxAudio]::Mute($false); [RaxAudio]::Set([int]$a.n)`, { n }); return `Volume is ${n}%.`; },
  volume_up: async (v) => `Volume is ${await powershell(`${WITH_AUDIO}[RaxAudio]::Mute($false); [RaxAudio]::Set([RaxAudio]::Get() + [int]$a.n); [RaxAudio]::Get()`, { n: num(v, 10) })}%.`,
  volume_down: async (v) => `Volume is ${await powershell(`${WITH_AUDIO}[RaxAudio]::Set([RaxAudio]::Get() - [int]$a.n); [RaxAudio]::Get()`, { n: num(v, 10) })}%.`,
  mute: async () => { await powershell(`${WITH_AUDIO}[RaxAudio]::Mute($true)`); return 'Sound is muted.'; },
  unmute: async () => { await powershell(`${WITH_AUDIO}[RaxAudio]::Mute($false)`); return 'Sound is back on.'; },
  brightness_set: async (v) => `Brightness is ${await brightness(num(v, 60))}%.`,
  brightness_up: async (v) => `Brightness is ${await brightness(num(v, 15), true)}%.`,
  brightness_down: async (v) => `Brightness is ${await brightness(-num(v, 15), true)}%.`,
  play_pause: async () => { await mediaKey(179); return 'Done.'; },
  next_track: async () => { await mediaKey(176); return 'Next track.'; },
  previous_track: async () => { await mediaKey(177); return 'Previous track.'; },
  lock: async () => { await powershell('rundll32.exe user32.dll,LockWorkStation'); return 'Locked.'; },
  sleep: async () => { await powershell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false) | Out-Null"); return 'Going to sleep.'; },
  shutdown: async () => { await powershell('shutdown.exe /s /t 30'); return 'Shutting down in 30 seconds. Say "cancel shutdown" to stop it.'; },
  restart: async () => { await powershell('shutdown.exe /r /t 30'); return 'Restarting in 30 seconds. Say "cancel shutdown" to stop it.'; },
  cancel_shutdown: async () => { await powershell('shutdown.exe /a'); return 'Shutdown cancelled.'; },
  show_desktop: async () => { await powershell('(New-Object -ComObject Shell.Application).ToggleDesktop()'); return 'Done.'; },
  wifi_on: async () => { await powershell(RADIO, { kind: 'WiFi', state: 'On' }); return 'Wi-Fi is on.'; },
  wifi_off: async () => { await powershell(RADIO, { kind: 'WiFi', state: 'Off' }); return 'Wi-Fi is off. I can only do basic commands until it is back on.'; },
  bluetooth_on: async () => { await powershell(RADIO, { kind: 'Bluetooth', state: 'On' }); return 'Bluetooth is on.'; },
  bluetooth_off: async () => { await powershell(RADIO, { kind: 'Bluetooth', state: 'Off' }); return 'Bluetooth is off.'; },
  dark_mode: async () => { await theme(false); return 'Dark mode is on.'; },
  light_mode: async () => { await theme(true); return 'Light mode is on.'; },
};
const ASK_FIRST = {
  shutdown: ['Shut down this laptop?', 'Unsaved work in open apps may be lost.', 'Shut down'],
  restart: ['Restart this laptop?', 'Unsaved work in open apps may be lost.', 'Restart'],
  sleep: ['Put this laptop to sleep?', 'I stop listening until you wake it.', 'Sleep'],
  wifi_off: ['Turn off Wi-Fi?', 'I need the internet for most answers.', 'Turn off'],
};

const PROPER = { youtube: 'YouTube', github: 'GitHub', linkedin: 'LinkedIn', chatgpt: 'ChatGPT', tiktok: 'TikTok', powerpoint: 'PowerPoint', cmd: 'Command Prompt', 'vs code': 'VS Code', vscode: 'VS Code' };
const proper = (n) => PROPER[n.toLowerCase()] || (n === n.toLowerCase() ? n.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase()) : n);

function safeUrl(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('No website was given.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  const u = new URL(s);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('I only open normal web addresses.');
  return u.href;
}

// The user approves every command, but some are refused outright because one
// misheard word could cost them their files or their Windows.
function refuse(command) {
  const c = String(command).toLowerCase().replace(/\s+/g, ' ');
  if (/\b(format-volume|clear-disk|initialize-disk|remove-partition|diskpart|bcdedit|vssadmin|cipher \/w|disable-computerrestore|set-mppreference|add-mppreference)\b|\bformat(\.com)? [a-z]:/.test(c)) return 'That command could damage Windows, so I will not run it.';
  const deletes = /\b(remove-item|rm|ri|del|erase|rd|rmdir)\b/.test(c) && /(-r\w*|\/s)\b/.test(c);
  if (deletes && /([a-z]:\\?(users|windows|program files( \(x86\))?|programdata)?(\\[^\\ ]*)?\\?["']?( |$|\*)|\$env:|\$home|%userprofile%|~)/.test(c)) return 'That command could delete a lot of your files, so I will not run it.';
  if (/\b(iex|invoke-expression|downloadstring|downloadfile|frombase64string)\b|\s-e(nc?\w*)?\s|(iwr|invoke-webrequest|curl|wget).*\|/.test(c)) return 'That command hides or downloads other code, so I will not run it.';
  return '';
}

const tools = [
  {
    name: 'open_app', group: 'core',
    description: 'Open an installed app, a well-known website, or Windows Settings by name.',
    params: { name: { type: 'string' } }, required: ['name'],
    async run({ name }, ctx) {
      const q = String(name).toLowerCase().trim().replace(/\s+(app|application)$/, '');
      if (q === 'whatsapp') return ctx.whatsapp.show();
      const alias = APPS[q];
      if (!alias && SITES[q]) { await ctx.openExternal(SITES[q]); return `Opened ${proper(name)}.`; }
      const found = await powershell(`
if ($a.alias) { try { Start-Process $a.alias; 'OK:' + $a.name; exit 0 } catch {} }
$apps = Get-StartApps
$q = $a.name
$m = $apps | ? { $_.Name -eq $q } | Select-Object -First 1
if (-not $m) { $m = $apps | ? { $_.Name.ToLower().StartsWith($q.ToLower()) } | Sort-Object { $_.Name.Length } | Select-Object -First 1 }
if (-not $m) { $m = $apps | ? { $_.Name.ToLower().Contains($q.ToLower()) } | Sort-Object { $_.Name.Length } | Select-Object -First 1 }
if ($m) { Start-Process explorer.exe ('shell:AppsFolder\\' + $m.AppID); 'OK:' + $m.Name; exit 0 }
$w = $q.ToLower().Split(' ')[0]
'NONE:' + (($apps | ? { $_.Name.ToLower().Contains($w) } | Select-Object -First 6 -ExpandProperty Name) -join ', ')`, { name: alias && alias[0] === '=' ? alias.slice(1) : q, alias: alias && alias[0] !== '=' ? alias : '' });
      if (found.startsWith('OK:')) return `Opened ${alias ? proper(name) : found.slice(3)}.`;
      const near = found.replace('NONE:', '');
      throw new Error(`No installed app is called "${name}".${near ? ` Similar ones: ${near}.` : ''}`);
    },
  },
  {
    name: 'close_app', group: 'core', description: 'Close a running app by name.',
    params: { name: { type: 'string' } }, required: ['name'],
    confirm: ({ name }) => ({ title: `Close ${name}?`, body: 'Unsaved work in it may ask to be saved.', action: 'Close it' }),
    async run({ name }) {
      const q = String(name).toLowerCase().trim();
      const out = await powershell(`
$p = Get-Process | ? { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -eq $a.alias -or $_.ProcessName.ToLower().Contains($a.q) -or $_.MainWindowTitle.ToLower().Contains($a.q)) -and $_.ProcessName -ne 'RAX AI' }
$n = 0; foreach ($x in $p) { if ($x.CloseMainWindow()) { $n++ } }; $n`, { q, alias: APPS[q] || q });
      if (Number(out) > 0) return `Closed ${name}.`;
      throw new Error(`${name} does not have a window open.`);
    },
  },
  {
    name: 'open_website', group: 'core',
    description: 'Open a web address, or search a site in the browser (google, youtube, maps, daraz, amazon, github, wikipedia).',
    params: { url: { type: 'string' }, search: { type: 'string', description: 'words to search for' }, site: { type: 'string', enum: Object.keys(SEARCH) } },
    async run({ url, search, site }, ctx) {
      if (search) { await ctx.openExternal((SEARCH[site] || SEARCH.google) + encodeURIComponent(search)); return `Opened ${site || 'Google'} results for "${search}".`; }
      const known = SITES[String(url || '').toLowerCase().trim()];
      await ctx.openExternal(known || safeUrl(url));
      return `Opened ${url}.`;
    },
  },
  {
    name: 'laptop_control', group: 'core', description: 'Change sound, brightness, media, Wi-Fi, Bluetooth, theme or power.',
    params: { action: { type: 'string', enum: Object.keys(CONTROL) }, value: { type: 'number', description: 'percent, for volume and brightness' } }, required: ['action'],
    confirm: ({ action }) => (ASK_FIRST[action] ? { title: ASK_FIRST[action][0], body: ASK_FIRST[action][1], action: ASK_FIRST[action][2] } : null),
    run({ action, value }) {
      if (!CONTROL[action]) throw new Error(`I can't do "${action}".`);
      return CONTROL[action](value);
    },
  },
  {
    name: 'laptop_status', group: 'core', description: 'Battery, memory, disk space, uptime, Wi-Fi name and the busiest apps.', params: {},
    async run() {
      const base = { memory_used_percent: Math.round(100 * (1 - os.freemem() / os.totalmem())), memory_total_gb: Math.round(os.totalmem() / 2 ** 30), uptime_hours: Math.round(os.uptime() / 360) / 10, processor: (os.cpus()[0] || {}).model };
      const extra = await powershell(`
$b = Get-CimInstance Win32_Battery | Select-Object -First 1
$d = Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | % { @{ drive = $_.DeviceID; free_gb = [math]::Round($_.FreeSpace/1GB); total_gb = [math]::Round($_.Size/1GB) } }
$w = ((netsh wlan show interfaces) | Select-String '^\\s+SSID\\s+:\\s+(.+)$' | Select-Object -First 1); $ssid = if ($w) { $w.Matches[0].Groups[1].Value.Trim() } else { $null }
$t = Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 5 | % { @{ app = $_.ProcessName; memory_mb = [math]::Round($_.WorkingSet64/1MB) } }
@{ battery_percent = $b.EstimatedChargeRemaining; charging = ($b.BatteryStatus -eq 2); disks = @($d); wifi = $ssid; biggest_apps = @($t) } | ConvertTo-Json -Depth 4 -Compress`);
      return { ...base, ...JSON.parse(extra) };
    },
  },
  {
    name: 'type_text', group: 'core', description: 'Type text into whatever app the user has open in front (not for sending messages).',
    params: { text: { type: 'string' }, press_enter: { type: 'boolean' } }, required: ['text'],
    confirm: ({ text, press_enter }) => ({ title: press_enter ? 'Type this and press Enter?' : 'Type this into the open window?', body: text, action: 'Type it' }),
    async run({ text, press_enter }, ctx) {
      const before = ctx.clipboard.readText();
      await ctx.stepAside();
      ctx.clipboard.writeText(String(text));
      await powershell("Add-Type -AssemblyName System.Windows.Forms; Start-Sleep -Milliseconds 350; [System.Windows.Forms.SendKeys]::SendWait('^v'); if ($a.enter) { Start-Sleep -Milliseconds 150; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }; Start-Sleep -Milliseconds 250", { enter: Boolean(press_enter) });
      ctx.clipboard.writeText(before);
      return 'Typed it.';
    },
  },
  {
    name: 'clipboard', group: 'files', description: 'Read what the user copied, or copy text for them.',
    params: { action: { type: 'string', enum: ['read', 'write'] }, text: { type: 'string' } }, required: ['action'],
    async run({ action, text }, ctx) {
      if (action === 'write') { ctx.clipboard.writeText(String(text || '')); return 'Copied.'; }
      return ctx.clipboard.readText().slice(0, 6000) || 'Nothing is copied.';
    },
  },
  {
    name: 'run_powershell', group: 'power', description: 'Run a PowerShell command when no other tool fits. The user approves each one.',
    params: { command: { type: 'string' }, reason: { type: 'string', description: 'one plain sentence: what it does' } }, required: ['command', 'reason'],
    confirm: ({ command, reason }) => ({ title: 'Run this command on your laptop?', body: String(reason || ''), code: String(command), action: 'Run it', always: true }),
    async run({ command }) {
      const no = refuse(command);
      if (no) throw new Error(no);
      return (await powershell(`& ([scriptblock]::Create($a.command)) | Out-String -Width 160`, { command }, { timeout: 60000 })) || 'It finished with no output.';
    },
  },
  {
    name: 'security_check', group: 'security', description: 'Read-only safety check: antivirus, firewall, updates and apps that start with Windows.', params: {},
    async run() {
      return JSON.parse(await powershell(`
$r = @{}
try { $m = Get-MpComputerStatus; $r.antivirus_on = $m.AntivirusEnabled; $r.live_protection_on = $m.RealTimeProtectionEnabled; $r.virus_list_age_days = $m.AntivirusSignatureAge; $r.last_quick_scan_age_days = $m.QuickScanAge } catch { $r.antivirus = 'Windows Defender is not reporting; another antivirus may be in use' }
try { $r.recent_threats = @(Get-MpThreatDetection | Select-Object -First 5 | % { $_.Resources -join ',' }) } catch {}
try { $r.firewall = @(Get-NetFirewallProfile | % { @{ network = $_.Name; on = [bool]$_.Enabled } }) } catch {}
try { $r.last_updates = @(Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 3 | % { $_.HotFixID + ' ' + $_.InstalledOn.ToString('yyyy-MM-dd') }) } catch {}
try { $r.starts_with_windows = @(Get-CimInstance Win32_StartupCommand | Select-Object -First 20 | % { $_.Name }) } catch {}
$r | ConvertTo-Json -Depth 4 -Compress`, {}, { timeout: 45000 }));
    },
  },
];

module.exports = { tools, APPS, SITES, SEARCH, CONTROL, safeUrl, refuse, AUDIO_CS };
