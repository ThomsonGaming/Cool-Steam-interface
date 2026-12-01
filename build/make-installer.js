// Builds dist/Cool-Steam-Interface-Setup-<version>.exe from dist/win-unpacked with NSIS.
// Works on Windows, Linux and macOS (no Wine needed). Run after `electron-builder --win`.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const src = path.join(root, 'dist', 'win-unpacked');
if (!fs.existsSync(src)) throw new Error('dist/win-unpacked not found. Run `electron-builder --win` first.');

function findNsis() {
  if (process.env.NSIS_DIR) return process.env.NSIS_DIR;
  const cacheRoot = process.env.ELECTRON_BUILDER_CACHE
    || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache')
      : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches', 'electron-builder')
        : path.join(os.homedir(), '.cache', 'electron-builder'));
  const dir = path.join(cacheRoot, 'nsis');
  const found = fs.existsSync(dir) && fs.readdirSync(dir).filter((d) => /^nsis-\d/.test(d)).sort().pop();
  if (!found) throw new Error('NSIS not found. Run electron-builder once with the nsis target, or set NSIS_DIR.');
  return path.join(dir, found);
}

function dirSizeKb(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? dirSizeKb(p) * 1024 : fs.statSync(p).size;
  }
  return Math.round(total / 1024);
}

const nsisDir = findNsis();
const makensis = process.platform === 'win32' ? path.join(nsisDir, 'makensis.exe')
  : path.join(nsisDir, process.platform === 'darwin' ? 'mac' : 'linux', 'makensis');
if (process.platform !== 'win32') fs.chmodSync(makensis, 0o755);

const version = pkg.version;
const versionNum = version.split('-')[0].split('.').concat(['0', '0', '0']).slice(0, 3).join('.');
const out = path.join(root, 'dist', `Cool-Steam-Interface-Setup-${version}.exe`);
const sep = process.platform === 'win32' ? '/' : '-';
execFileSync(makensis, [
  `${sep}V2`,
  `${sep}DVERSION=${version}`,
  `${sep}DVERSION_NUM=${versionNum}`,
  `${sep}DSRC_DIR=${src}`,
  `${sep}DOUT_FILE=${out}`,
  `${sep}DICON=${path.join(__dirname, 'icon.ico')}`,
  `${sep}DSIZE_KB=${dirSizeKb(src)}`,
  path.join(__dirname, 'installer.nsi'),
], { stdio: 'inherit', env: { ...process.env, NSISDIR: nsisDir } });
console.log(`  • built installer  file=${path.relative(root, out)}`);
