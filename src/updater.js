'use strict';
// Update checking: reads a small JSON manifest (downloads/latest.json on main), compares versions,
// downloads the new installer, checks its SHA-256, and hands over to it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Where the app looks for updates. GitHub only serves this to everyone if the repository is public.
// CSI_UPDATE_URL can point at a different file for testing; players always use the main branch.
const MANIFEST_URL = process.env.CSI_UPDATE_URL
  || 'https://raw.githubusercontent.com/ThomsonGaming/Cool-Steam-interface/main/downloads/latest.json';
// Installers are only downloaded from these hosts.
const ALLOWED_HOSTS = new Set(['raw.githubusercontent.com', 'github.com', 'objects.githubusercontent.com', 'media.githubusercontent.com']);

// Splits "0.1.0-beta.3" into numbers [0, 1, 0] and pre-release parts ['beta', '3']. Null if it isn't a version.
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v || '').trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] };
}

/** Semantic-version compare: -1, 0 or 1. 0.1.0-beta.2 < 0.1.0-beta.10 < 0.1.0 < 0.1.1. */
function compareVersions(a, b) {
  const A = parseVersion(a);
  const B = parseVersion(b);
  if (!A || !B) throw new Error(`Not a version: ${!A ? a : b}`);
  // Compare major, minor, patch first.
  for (let i = 0; i < 3; i++) if (A.nums[i] !== B.nums[i]) return A.nums[i] < B.nums[i] ? -1 : 1;
  // Same numbers: a pre-release (beta) comes before the final release.
  if (!A.pre.length || !B.pre.length) return A.pre.length === B.pre.length ? 0 : A.pre.length ? -1 : 1;
  // Both are pre-releases: compare part by part; numbers numerically (beta.2 < beta.10), words alphabetically.
  for (let i = 0; i < Math.max(A.pre.length, B.pre.length); i++) {
    const x = A.pre[i];
    const y = B.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) { if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1; } else if (nx !== ny) return nx ? -1 : 1;
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

// Checks the update file before anything is trusted: a real version, an https download from GitHub,
// and a SHA-256 checksum. Returns a cleaned copy, or throws a message for the player.
function validateManifest(m) {
  if (!m || typeof m !== 'object') throw new Error('Update information is not valid.');
  if (!parseVersion(m.version)) throw new Error('Update information has no valid version.');
  let u;
  try { u = new URL(m.url); } catch { throw new Error('Update information has no valid download address.'); }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) throw new Error('Update download address is not allowed.');
  if (!/^[0-9a-f]{64}$/i.test(m.sha256 || '')) throw new Error('Update information has no valid checksum.');
  return {
    version: String(m.version),
    url: u.toString(),
    sha256: m.sha256.toLowerCase(),
    size: Number(m.size) || 0,
    // Release notes, cut to a sensible length.
    notes: typeof m.notes === 'string' ? m.notes.slice(0, 2000) : '',
    published: typeof m.published === 'string' ? m.published : null,
  };
}

// Fetches the update file and says whether it's newer than `currentVersion`.
// `fetchImpl` lets the tests pass a fake network.
async function checkForUpdate(currentVersion, { fetchImpl = fetch, url = MANIFEST_URL } = {}) {
  let res;
  try {
    // no-store: always ask GitHub, never use an old cached copy.
    res = await fetchImpl(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('Couldn’t reach the update server. Check your internet connection.');
  }
  if (res.status === 404) throw new Error('Update information isn’t available. (The project repository may be private.)');
  if (!res.ok) throw new Error(`The update server returned an error (${res.status}).`);
  let json;
  try { json = await res.json(); } catch { throw new Error('Update information is not valid.'); }
  const m = validateManifest(json);
  // Only newer versions count as available, so the launcher never offers a downgrade.
  return { current: currentVersion, ...m, available: compareVersions(m.version, currentVersion) > 0 };
}

/** Downloads the installer to `dir`, reporting progress (0..1), and verifies size and SHA-256. */
async function downloadUpdate(manifest, dir, { fetchImpl = fetch, onProgress = () => {} } = {}) {
  const m = validateManifest(manifest);
  fs.mkdirSync(dir, { recursive: true });
  // The version is cleaned before it goes into a file name.
  const file = path.join(dir, `Cool-Steam-Interface-Setup-${m.version.replace(/[^0-9A-Za-z.-]/g, '')}.exe`);
  // Download to a .part file first; it only gets its real name once it's verified.
  const tmp = `${file}.part`;
  const res = await fetchImpl(m.url, { signal: AbortSignal.timeout(10 * 60 * 1000) });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`);
  // Expected size, for the progress bar.
  const total = m.size || Number(res.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(tmp);
  let received = 0;
  try {
    // Stream the download: write each piece to disk and add it to the checksum as it arrives.
    for await (const chunk of res.body) {
      const buf = Buffer.from(chunk);
      hash.update(buf);
      received += buf.length;
      // If the disk is slower than the network, wait before writing more.
      if (!out.write(buf)) await new Promise((r) => out.once('drain', r));
      if (total) onProgress(Math.min(1, received / total));
    }
    await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
  } catch (e) {
    // Interrupted: delete the partial file so nothing half-downloaded is ever run.
    out.destroy();
    fs.rmSync(tmp, { force: true });
    throw new Error(`Download failed: ${e.message}`);
  }
  // Check the size, then the checksum. Any mismatch deletes the file.
  if (m.size && received !== m.size) { fs.rmSync(tmp, { force: true }); throw new Error('The download was incomplete. Please try again.'); }
  if (hash.digest('hex') !== m.sha256) { fs.rmSync(tmp, { force: true }); throw new Error('The download didn’t match its checksum, so it wasn’t installed.'); }
  // Verified: give it its real name.
  fs.renameSync(tmp, file);
  onProgress(1);
  return file;
}

/** Writes downloads/latest.json for a built installer (used by build/make-manifest.js). */
// Used when publishing: describes a built installer (version, address, checksum, size, notes, date).
function buildManifest({ version, file, url, notes }) {
  const data = fs.readFileSync(file);
  return {
    version,
    url,
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
    size: data.length,
    notes: notes || '',
    published: new Date().toISOString().slice(0, 10),
  };
}

module.exports = { MANIFEST_URL, parseVersion, compareVersions, validateManifest, checkForUpdate, downloadUpdate, buildManifest };
