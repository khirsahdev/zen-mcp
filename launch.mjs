// Starts Zen on a profile of its own, so the agent never touches the user's tabs or logins.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const isWsl = process.platform === 'linux' && existsSync('/proc/version')
  && /microsoft/i.test(readFileSync('/proc/version', 'utf8'));

/** The agent profile folder, as this process sees it. */
function profileDir() {
  if (process.platform === 'darwin') return join(homedir(), 'Library/Application Support/zen-agent');
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA, 'zen-agent');
  if (!isWsl) throw new Error('zen_launch supports Windows, WSL and macOS');
  const local = run('/mnt/c/Windows/System32/cmd.exe', ['/d', '/c', 'echo %LOCALAPPDATA%']).trim();
  return local.replace(/^([A-Z]):/i, (_, d) => `/mnt/${d.toLowerCase()}`).replaceAll('\\', '/') + '/zen-agent';
}

let profile;

/** Zen writes the port it took here; null when no agent Zen is listening. */
export async function zenPort() {
  try {
    const port = JSON.parse(readFileSync(join(profile ??= profileDir(), 'WebDriverBiDiServer.json'), 'utf8')).ws_port;
    return await portOpen(port) ? port : null;
  } catch (e) {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return null;
    throw e;
  }
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = connect({ port, host: '127.0.0.1' });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(1000, () => done(false));
    s.on('connect', () => done(true));
    s.on('error', () => done(false));
  });
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { windowsHide: true, encoding: 'utf8', timeout: 150000, cwd: isWsl ? '/mnt/c' : undefined });
  if (r.error || r.status !== 0) throw new Error(`Cannot start Zen: ${r.error?.message || r.stderr || r.status}`);
  return r.stdout;
}

/** Returns false when the agent's Zen is already running. */
export async function launchZen() {
  if (await zenPort()) return false;
  rmSync(join(profile, 'WebDriverBiDiServer.json'), { force: true }); // left by a crash
  // Port 0: Zen picks a free one. A closing Zen holds its profile for about a minute; wait for that first.
  if (process.platform === 'win32' || isWsl) {
    // A scheduled task, because WSL and ssh shells live in session 0 where the desktop is not visible.
    const ps = `$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$prof = "$env:LOCALAPPDATA\\zen-agent"
New-Item -ItemType Directory -Force $prof | Out-Null
$exe = "$env:ProgramFiles\\Zen Browser\\zen.exe"
if (!(Test-Path $exe)) { throw "Zen not found at $exe" }
$lock = "$prof\\parent.lock"
for ($i = 0; Test-Path $lock; $i++) {
  try { [IO.File]::Open($lock, 'Open', 'ReadWrite', 'None').Close(); break }
  catch { if ($i -ge 120) { throw 'The previous agent Zen is still closing' }; Start-Sleep 1 }
}
$a = New-ScheduledTaskAction -Execute $exe -Argument "--no-remote --profile \`"$prof\`" --remote-debugging-port 0"
$p = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\\$env:USERNAME" -LogonType Interactive
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0 -MultipleInstances Parallel
Register-ScheduledTask -TaskName ZenAgent -Action $a -Principal $p -Settings $s -Force | Out-Null
Start-ScheduledTask -TaskName ZenAgent`;
    const root = isWsl ? '/mnt/c/Windows' : process.env.SystemRoot;
    run(join(root, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')]);
  } else if (process.platform === 'darwin') {
    mkdirSync(profile, { recursive: true });
    // lsof exits 1 when nobody holds the lock
    const lock = join(profile, '.parentlock');
    for (let i = 0; existsSync(lock) && spawnSync('/usr/sbin/lsof', [lock]).status === 0; i++) {
      if (i >= 120) throw new Error('The previous agent Zen is still closing');
      await new Promise((r) => setTimeout(r, 1000));
    }
    run('open', ['-na', '/Applications/Zen.app', '--args', '--no-remote', '--profile', profile,
      '--remote-debugging-port', '0']);
  } else {
    throw new Error('zen_launch supports Windows, WSL and macOS');
  }

  for (let i = 0; i < 60; i++) {
    if (await zenPort()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Zen did not open its control port in 30 s`);
}
