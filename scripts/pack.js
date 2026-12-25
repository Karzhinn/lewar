// Builds dist/Lewar/Lewar.exe (the Electron runtime plus this app, no installer)
// and zips it into dist/Lewar-<version>-win-x64.zip, ready to hand out.
// The exe is Electron's own file, renamed but otherwise byte-for-byte untouched. That matters:
// Windows Smart App Control only runs programs it recognizes, and editing the exe (icon, version info)
// would make it block ours. Real code signing is the proper long-term fix.
// Run with: npm run pack
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const asar = require('@electron/asar');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const dist = path.join(root, 'dist');
const out = path.join(dist, '.build', 'Lewar');
const live = path.join(dist, 'Lewar');
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const zip = path.join(dist, `Lewar-${pkg.version}-win-x64.zip`);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.cpSync(electronDist, out, { recursive: true });
fs.renameSync(path.join(out, 'electron.exe'), path.join(out, 'Lewar.exe'));
fs.rmSync(path.join(out, 'resources', 'default_app.asar'), { force: true });
// Electron's own licence files stay as they are; ours goes next to them.
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE.lewar.txt'));
fs.copyFileSync(path.join(root, 'assets', 'icon.ico'), path.join(out, 'lewar.ico'));

const stage = path.join(dist, '.stage');
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
for (const item of ['src', 'assets']) fs.cpSync(path.join(root, item), path.join(stage, item), { recursive: true });
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, main: pkg.main }, null, 2));

asar.createPackage(stage, path.join(out, 'resources', 'app.asar')).then(() => {
  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(zip, { force: true });
  execFileSync('powershell.exe', ['-NoProfile', '-Command',
    'Compress-Archive -LiteralPath $env:PACK_FROM -DestinationPath $env:PACK_TO'], { env: { ...process.env, PACK_FROM: out, PACK_TO: zip } });
  const sha = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  fs.writeFileSync(zip + '.sha256', `${sha}  ${path.basename(zip)}\n`);
  console.log(`Zipped ${path.relative(root, zip)} (${Math.round(fs.statSync(zip).size / 1e6)} MB)`);

  const running = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    "@(Get-Process Lewar -ErrorAction SilentlyContinue | Where-Object { $_.Path -like ($env:PACK_LIVE + '*') }).Count"], { env: { ...process.env, PACK_LIVE: live } }).toString().trim();
  if (running !== '0') {
    console.log('Lewar is running from dist/Lewar, so that copy was left alone. Quit it and run this again to update it.');
    return;
  }
  fs.rmSync(live, { recursive: true, force: true });
  fs.renameSync(out, live);
  console.log('Built ' + path.join('dist', 'Lewar', 'Lewar.exe'));
});
