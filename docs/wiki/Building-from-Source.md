## Requirements

- [Node.js](https://nodejs.org) 18 or newer (20+ recommended)
- Git
- Steam, to try it with a real library

## Run it

```bash
git clone https://github.com/ThomsonGaming/Cool-Steam-interface.git
cd Cool-Steam-interface
npm install
npm start               # full screen
npm run start:windowed  # in a window
```

To try the interface without Steam, open `renderer/index.html` in a browser; it shows a demo library. To point the launcher at another Steam folder, set `STEAM_PATH`.

## Test

```bash
npm test
```

This runs the Node test suites in `test/`:

| File | Covers |
|---|---|
| `steam.test.js` | VDF parsing, library scanning across drives, art cache layouts, cleaning odd values |
| `store.test.js` | store data parsing and filtering |
| `account.test.js` | local account, OpenID checks (tampered responses, nonce, replay, cancel), key encryption, Web API parsing, private profiles, friendly errors |
| `updater.test.js` | version ordering, update file checks, checksum and incomplete downloads |

## Build the Windows setup file

```bash
npm run dist:win      # dist/Cool-Steam-Interface-Setup-<version>.exe + portable zip
npm run release:win   # also copies the installer to downloads/ and writes downloads/latest.json
```

- Works on **Windows, Linux or macOS**, and doesn't need Wine.
- `electron-builder` packages the app, and `build/after-pack.js` sets the `.exe` icon and version info with `resedit`.
- `build/make-installer.js` builds a per-user NSIS installer from `build/installer.nsi`. It uses the NSIS that electron-builder downloads, or set `NSIS_DIR`.

To change the icon, edit `build/icon.svg`, then run `node build/make-ico.js` (needs Playwright) to regenerate `icon.png` / `icon.ico`.

## Publish a release

See [[Updates]]. In short: bump the version, run `npm run release:win -- "notes"`, commit `downloads/`, and merge into `main`.

## Contributing

1. Work on a branch and open a pull request into `main`.
2. Run `npm test` before pushing.
3. For interface changes, check both styles (**T**) with a controller and with the keyboard.
4. Keep the launcher original: no Sony, Microsoft or Valve logos or branding.
