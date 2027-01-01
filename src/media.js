// Runs media.ps1 beside the app while "Now playing" is on. PowerShell ships with Windows and is
// trusted by Smart App Control, which a native add-on of ours would not be. Nothing is saved or sent anywhere.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

module.exports = (dataDir, onChange) => {
  const script = path.join(dataDir, 'media.ps1');
  let child = null, wanted = false, failures = 0, current = null;

  const publish = (value) => { current = value; onChange(value); };

  function start() {
    try {
      // PowerShell cannot run a file from inside app.asar, so it gets its own copy
      fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, 'media.ps1')));
    } catch (e) { return console.error('media helper', e); }
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const p = spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', script], { windowsHide: true });
    child = p;
    let buffer = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        try { publish(JSON.parse(line)); failures = 0; } catch { /* not ours */ }
      }
    });
    p.stderr.resume();
    p.stdin.on('error', () => {});
    p.on('error', (e) => console.error('media helper', e));
    p.on('close', () => {
      if (child !== p) return;
      child = null;
      publish(null);
      if (wanted && ++failures <= 3) setTimeout(() => wanted && !child && start(), 5000 * failures);
    });
  }

  return {
    get current() { return current; },
    set(on) {
      if (on === wanted) return;
      wanted = on;
      failures = 0;
      if (on) return start();
      const p = child;
      child = null;
      p?.stdin.end();
      publish(null);
    },
    command(name) {
      if (['toggle', 'next', 'prev'].includes(name)) child?.stdin.write(name + '\n');
    },
  };
};
