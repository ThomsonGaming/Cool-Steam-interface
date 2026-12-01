Cool Steam Interface is an [Electron](https://www.electronjs.org/) app: a Node.js **main process** that talks to Steam and Windows, and a sandboxed **renderer** (the interface) written in plain HTML, CSS and JavaScript, with no framework.

```
┌───────────────── main process (main.js) ──────────────────┐
│ src/steam.js    finds Steam, reads library + art cache    │
│ src/store.js    store details (description, screenshots)  │
│ src/account.js  local account, Sign in with Steam,        │
│                 encrypted key storage, Steam Web API      │
│ src/updater.js  update checks, download + checksum        │
│ csi-thumb://    tile thumbnails from Steam's art cache    │
└──────────────┬────────────────────────────────────────────┘
               │ IPC (preload.js exposes window.steamApi)
┌──────────────▼──────── renderer/ ─────────────────────────┐
│ app.js      screens, focus/navigation engine, controller, │
│             dialogs, sounds                               │
│ styles.css  both styles (Pulse, Nexus)                    │
└───────────────────────────────────────────────────────────┘
```

## Finding games

`src/steam.js` finds the Steam folder in this order:
1. the `STEAM_PATH` environment variable
2. the Windows registry (`HKCU\Software\Valve\Steam\SteamPath`)
3. the usual install folders

It then reads `steamapps\libraryfolders.vdf` for every library drive, and each `appmanifest_*.acf` for name, size, install state and last played. Tools and runtimes (Proton, Steamworks redistributables and so on) are skipped. Art comes from Steam's `appcache\librarycache`, in both the old flat layout and the newer per-game folders.

## Launching

Games start through Steam with `steam://rungameid/<appid>` (installs use `steam://install/<appid>`), so Steam handles everything it normally does. The main process only allows `steam://` links out of the interface.

## Navigation

The interface is a set of **zones** (rows or grids of focusable items). One small engine moves focus between them for:
- the D-pad, stick and arrow keys (with key repeat)
- the mouse

Controller input comes from the browser **Gamepad API** and is ignored while the window isn't focused or visible. When the window comes back, it waits until every button is released.

## Memory

- Tiles use small thumbnails served by the `csi-thumb://` protocol.
- Image caches are cleared after screen changes.
- While a game is in front, the launcher empties its screen and caches.

See [#10](https://github.com/ThomsonGaming/Cool-Steam-interface/issues/10) for measurements.

## Sign in with Steam

The main process opens Steam's OpenID 2.0 login in your browser, with a one-off `http://127.0.0.1:<port>` return address. When Steam redirects back, the response is checked (endpoint, return address, signed fields, a random nonce) and confirmed with Steam's `check_authentication`. Then the Steam ID is saved. Web API calls use your own key, stored with Electron `safeStorage`.

## Updates

`src/updater.js` reads `downloads/latest.json` from `main`, compares versions (pre-releases included), downloads the installer over https from GitHub, verifies size and SHA-256, and runs it. See [[Updates]].

## Building

See [[Building from Source|Building-from-Source]].
