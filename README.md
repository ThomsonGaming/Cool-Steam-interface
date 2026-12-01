# Cool Steam Interface

A console-style launcher for your **Steam library on PC**, with two looks you can switch between at any time:

| Style | Inspired by | What it looks like |
|---|---|---|
| **Pulse** | PlayStation 5 home screen | Deep-blue backdrop that becomes the selected game's art, a row of square game icons (the selected one grows and shows its name), a big title with a white **Play** pill, and a **Control center** that slides up from the bottom. |
| **Nexus** | Xbox dashboard | Dark, flat tiles with green accents, a large **Jump back in** tile, a **My games & apps** tile, and a **Guide** that slides in from the left. |

## Screenshots

**Pulse** home: the selected game's art fills the screen, with friends online below.

![Pulse home screen](docs/screenshots/pulse-home.jpg)

**Nexus** home: Jump back in, friends online, Steam shortcuts and recently played.

![Nexus home screen](docs/screenshots/nexus-home.jpg)

| Game details with achievements | Library: installed and owned games |
|---|---|
| ![Game details page](docs/screenshots/nexus-details.jpg) | ![Game library](docs/screenshots/pulse-library.jpg) |
| **Search with on-screen keyboard** | **Guide (Nexus)** |
| ![Search](docs/screenshots/nexus-search.jpg) | ![Guide](docs/screenshots/nexus-guide.jpg) |
| **Control center (Pulse)** | |
| ![Control center](docs/screenshots/pulse-control-center.jpg) | |

<sub>Screenshots use demo data: the games, cover art, friends and achievements are made up, and Steam's servers were simulated. With your own account you'll see your real library and Steam's artwork.</sub>

Both styles include:

- **Search**: type on your keyboard or use the on-screen keyboard with a controller. Initials work too, like `rdr2` or `gtav`.
- **Store**: browse Specials, Top sellers, New releases and Coming soon, or search the Steam store, with prices in your currency. **Buy in Steam** opens the game in Steam to finish the purchase; the launcher never handles payment.
- **Friends**: see who's online and what they're playing, get an alert when friends come online or start a game, and **Join game** when their game is open to join (needs [Sign in with Steam](#sign-in-with-steam-optional)).
- **Achievements**: every achievement for a game, with unlocked/locked filters and how rare each one is, plus the launcher's own achievements in the Guide.
- **Game details pages**: description, genres, Metacritic score and screenshots from the Steam store, plus Play, Open in Steam, Store page, Community, Verify files and Uninstall (Steam asks you to confirm before uninstalling).

It reads the games you have installed in Steam, uses the artwork Steam already downloaded (falling back to Steam's image servers), and starts games through Steam, so Steam Input, overlays, achievements and cloud saves all keep working.

## Sign in with Steam (optional)

On first launch you can **Sign in with Steam** to see your real profile and online status, every game you own (not just installed ones, with an **Install** button), your playtime, friends who are online, and achievement progress.

- You sign in on **Steam's own website in your web browser**. The app never sees your password.
- Steam also needs a personal **Web API key**. The app walks you through getting one from [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey). It's stored encrypted on your PC (Windows DPAPI via Electron `safeStorage`) and only sent to Steam. No key ships inside the app.
- If your Steam profile, game details or friends list are private, the app tells you and links to Steam's privacy settings.
- Without signing in, the app shows the Steam account that's signed in on your PC and your installed games.

Manage it from your avatar in the top bar, or **Account** in the Guide / Control center: refresh, change or remove the key, switch account, or sign out.

## Download (Windows)

**[⬇ Download Cool-Steam-Interface-Setup-0.1.0-beta.3.exe](https://github.com/ThomsonGaming/Cool-Steam-interface/raw/main/downloads/Cool-Steam-Interface-Setup-0.1.0-beta.3.exe)** (Windows 10/11, 64-bit, 85 MB). Double-click it to install. Older test builds stay in the git history.

Builds may also appear on the [Releases page](https://github.com/ThomsonGaming/Cool-Steam-interface/releases):

- **`Cool-Steam-Interface-Setup-<version>.exe`**: installer. Installs for your user only (no admin prompt), adds Start menu and desktop shortcuts, and can be removed from **Settings → Apps**.
- **`...-win-x64-portable.zip`**: no install. Unzip it anywhere and run `Cool Steam Interface.exe`.

**Updates:** the app checks for a new version shortly after it starts and every 6 hours. When one is out, it lets you know, and you can download and install it from **Check for updates** in the Guide / Control center. The download's SHA-256 checksum is verified before the installer runs. The app reads [`downloads/latest.json`](downloads/latest.json) from the **`main`** branch of this repository, so whatever is on `main` is what players are offered. Installs of 0.1.0-beta.2 and later check automatically; 0.1.0-beta.1 has no update checker, so download the new setup file once by hand.

Test builds aren't code-signed yet, so Windows SmartScreen may say *"Windows protected your PC"*. Click **More info → Run anyway**.

## Run from source

You need [Node.js](https://nodejs.org) 18 or newer and Steam.

```bash
npm install
npm start              # full screen
npm run start:windowed # in a window
```

If your Steam folder isn't found automatically, set `STEAM_PATH` to it (for example `D:\Steam`).

To preview the UI without installing anything, open `renderer/index.html` in a browser. It shows a demo library.

## Controls

| Action | Controller (Xbox / PlayStation) | Keyboard |
|---|---|---|
| Move | D-pad / left stick | Arrow keys |
| Play / select | A / ✕ | Enter |
| Back | B / ○ | Esc |
| Game details | X / □ | I (or right-click) |
| Search | R3 (click right stick) | / or S or Ctrl+F |
| Switch style (Pulse ⇄ Nexus) | Y / △ | T |
| Guide / Control center | View or Menu / Share or Options | G |
| Switch tabs (Home, Library, Search) | LB / RB | Q / E |
| Toggle full screen | — | F11 |

The mouse works too.

When you start a game, the launcher minimizes so the game gets focus, and it ignores your controller while it isn't the active window. Switch back with Alt+Tab, the taskbar, or the Steam button.

## Tip: launch it from Steam

Add it to Steam as a non-Steam game (**Games → Add a Non-Steam Game**) and point it at the Electron app, or at a shortcut running `npm start` in this folder. Then you can start it from Big Picture or the Steam Deck.

## Build the Windows release

```bash
npm run dist:win      # → dist/Cool-Steam-Interface-Setup-<version>.exe and a portable .zip
npm run release:win   # same, then copies the installer to downloads/ and writes downloads/latest.json
```

To publish an update: bump `version` in `package.json`, run `npm run release:win -- "What's new"`, commit `downloads/`, and merge it into `main`. Installed apps pick it up on their next check (at start-up and every 6 hours).

This works on Windows, Linux or macOS and doesn't need Wine. `build/after-pack.js` sets the app icon and version info with `resedit`, and `build/make-installer.js` builds the installer with NSIS from `build/installer.nsi`.

## Project layout

```
main.js          Electron window + safe IPC (only steam:// links can be opened)
preload.js       Bridge exposing library(), open(url), quit() to the UI
src/steam.js     Finds Steam, reads libraryfolders.vdf + appmanifest_*.acf, finds cached art
src/store.js     Fetches store info (description, genres, screenshots) for details pages
src/account.js   Steam account: local account, Sign in with Steam (OpenID), key storage, Steam Web API
src/updater.js   Update checks: reads downloads/latest.json, downloads and verifies the new installer
renderer/        The UI: index.html, styles.css (both styles), app.js (navigation, gamepad, sounds)
test/            Tests for the library scanner and store parser (npm test)
build/           App icon, Windows installer script and release build helpers
```

The interface uses its own name and design. It is not affiliated with Sony, Microsoft or Valve, and it doesn't use their logos.
