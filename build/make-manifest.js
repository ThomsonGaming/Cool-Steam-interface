// Copies the built installer into downloads/ and writes downloads/latest.json, which the app
// reads to check for updates. Run after `npm run dist:win` (or use `npm run release:win`).
// Optional: node build/make-manifest.js "Release notes shown in the app"
const fs = require('fs');
const path = require('path');
const { buildManifest } = require('../src/updater');

const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const name = `Cool-Steam-Interface-Setup-${version}.exe`;
const built = path.join(root, 'dist', name);
if (!fs.existsSync(built)) throw new Error(`${path.relative(root, built)} not found. Run npm run dist:win first.`);

const downloads = path.join(root, 'downloads');
fs.mkdirSync(downloads, { recursive: true });
// Keep only the newest installer in the folder (older ones stay in git history).
for (const f of fs.readdirSync(downloads)) if (/^Cool-Steam-Interface-Setup-.*\.exe$/.test(f) && f !== name) fs.rmSync(path.join(downloads, f));
fs.copyFileSync(built, path.join(downloads, name));

const manifest = buildManifest({
  version,
  file: path.join(downloads, name),
  url: `https://raw.githubusercontent.com/ThomsonGaming/Cool-Steam-interface/main/downloads/${name}`,
  notes: process.argv[2] || '',
});
fs.writeFileSync(path.join(downloads, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`  • wrote downloads/latest.json  version=${version} sha256=${manifest.sha256.slice(0, 12)}…`);
