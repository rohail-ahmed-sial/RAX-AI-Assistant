'use strict';
// Runs a PowerShell script. Values from the user or the AI are passed as data in
// an environment variable ($a.name), never pasted into the script text.
const { spawn } = require('child_process');

function powershell(script, args = {}, { timeout = 20000, signal } = {}) {
  if (process.platform !== 'win32' && !process.env.RAX_POWERSHELL) {
    return Promise.reject(new Error('This only works on Windows.'));
  }
  const full = [
    "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'",
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    '$a = $env:RAX_ARGS | ConvertFrom-Json',
    script,
  ].join('\n');
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.RAX_POWERSHELL || 'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(full, 'utf16le').toString('base64')],
      { windowsHide: true, env: { ...process.env, RAX_ARGS: JSON.stringify(args) }, signal });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Windows took too long to finish that.')); }, timeout);
    child.stdout.on('data', (d) => { if (out.length < 200000) out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { if (err.length < 20000) err += d.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error(cleanError(err) || `Windows returned error ${code}.`));
    });
  });
}

// PowerShell writes errors as CLIXML when its output is captured.
function cleanError(err) {
  let text = err;
  if (/#< CLIXML/.test(err)) {
    text = [...err.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => m[1]).join('')
      .replace(/_x000D__x000A_/g, '\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  }
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !/^(\+|At line|At char)/.test(l)).join(' ').slice(0, 400);
}

module.exports = { powershell, cleanError };
