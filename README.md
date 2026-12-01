# Cool Steam Interface

A console-style launcher for your **Steam library on PC**, with two looks you can switch between at any time:

| Style | Inspired by | What it looks like |
|---|---|---|
| **Pulse** | PlayStation 5 home screen | Deep-blue backdrop that becomes the selected game's art, a row of square game icons (the selected one grows and shows its name), a big title with a white **Play** pill, and a **Control center** that slides up from the bottom. |
| **Nexus** | Xbox dashboard | Dark, flat tiles with green accents, a large **Jump back in** tile, a **My games & apps** tile, and a **Guide** that slides in from the left. |

It reads the games you have installed in Steam, uses the artwork Steam already downloaded (falling back to Steam's image servers), and starts games through Steam, so Steam Input, overlays, achievements and cloud saves all keep working.

## Run it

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
| Switch style (Pulse ⇄ Nexus) | Y / △ | T |
| Guide / Control center | View or Menu / Share or Options | G |
| Switch tabs | LB / RB | Q / E |
| Toggle full screen | — | F11 |

The mouse works too.

## Tip: launch it from Steam

Add it to Steam as a non-Steam game (**Games → Add a Non-Steam Game**) and point it at the Electron app, or at a shortcut running `npm start` in this folder. Then you can start it from Big Picture or the Steam Deck.

## Project layout

```
main.js          Electron window + safe IPC (only steam:// links can be opened)
preload.js       Bridge exposing library(), open(url), quit() to the UI
src/steam.js     Finds Steam, reads libraryfolders.vdf + appmanifest_*.acf, finds cached art
renderer/        The UI: index.html, styles.css (both styles), app.js (navigation, gamepad, sounds)
test/            Tests for the Steam library scanner (npm test)
```

The interface uses its own name and design. It is not affiliated with Sony, Microsoft or Valve, and it doesn't use their logos.
