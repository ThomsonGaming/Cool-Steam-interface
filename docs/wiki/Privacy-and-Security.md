## What the launcher reads on your PC

| What | Why |
|---|---|
| Steam's `libraryfolders.vdf` and `appmanifest_*.acf` files | to list installed games, their size and when you last played |
| Steam's image cache (`appcache\librarycache`) | game covers and backgrounds |
| `config\loginusers.vdf` and `config\avatarcache` | the name and picture of the Steam account signed in on this PC |

It only reads these files. It never changes your Steam files.

## What it stores

All of it lives in `%APPDATA%\cool-steam-interface`:
- **Settings:** your style, sounds and sort order.
- **`account.json`:** your **Steam ID** (if you signed in) and your **Web API key, encrypted** with Windows' data protection for your user account. If Windows offers no secure storage, the key is only kept in memory until you close the app, and is never written in plain text.

Delete the folder to remove everything. See [[Troubleshooting]].

## What it sends, and where

| To | When | What |
|---|---|---|
| `steamcommunity.com` | you choose **Sign in with Steam** | the standard OpenID sign-in, which happens in your web browser; the launcher then asks Steam to confirm the result |
| `api.steampowered.com` | you're signed in with a key | your Steam ID and key, to read your profile, owned games, friends and achievements |
| `store.steampowered.com` | you open a game page or the Store tab | the game's app ID or your store search text, to read store details, prices and lists |
| Steam's image servers | a game has no cached art | the game's app ID, to download its cover |
| `raw.githubusercontent.com` / `github.com` | update checks | nothing personal; it downloads the version file and, if you choose, the new setup file |

There are **no analytics, no tracking and no accounts of our own**. The launcher never handles payments: buying always happens in the Steam client.

Friend alerts check your friends list about once a minute while you're signed in.

## Safety measures

- **Sign-in:** your password is only ever typed on Steam's website, never in the launcher. The sign-in response is checked (it must come from Steam, for this sign-in, with all important fields signed) and then confirmed directly with Steam.
- **Links:** the interface can only open `steam://` links, plus two fixed Steam web pages (the API key page and privacy settings).
- **Images:** only https image addresses from outside data are shown. Thumbnails are only made from Steam's art cache for known games.
- **Updates:** they're only downloaded over https from GitHub, and only run if their SHA-256 checksum matches.
- **Isolation:** the interface runs isolated from the rest of the app (Electron context isolation, no Node.js access), with a strict Content Security Policy.

## Reporting a security problem

Please don't post security problems publicly. [Open an issue](https://github.com/ThomsonGaming/Cool-Steam-interface/issues/new) that only says you have a security report and how to contact you, and the maintainer will follow up.
