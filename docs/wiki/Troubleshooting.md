## "No Steam games found"

- Make sure **Steam is installed** and you've installed at least one game.
- The launcher looks for Steam in the Windows registry, then in `C:\Program Files (x86)\Steam`. If Steam is somewhere unusual, set an environment variable called **`STEAM_PATH`** to your Steam folder (for example `D:\Steam`), then restart the launcher.
- Games on other drives are found through Steam's own `steamapps\libraryfolders.vdf`. If a drive is missing, open Steam once so it updates that file.

## Game art is missing

- Covers come from Steam's own image cache, or from Steam's servers when that's empty. If you see coloured tiles with names, you're probably offline, or Steam hasn't downloaded art for that game yet. Opening your library in Steam usually fixes it.
- Some tools and very old games have no art at all.

## The controller doesn't work

- Click the launcher window once, or Alt+Tab to it. The launcher ignores the controller while another window is in front (on purpose, so game presses don't reach it).
- If you held a button while switching back, let go of everything once; then input resumes.
- **Steam Input:** when the launcher is started from Steam, Steam may change what the controller sends. In Steam, open the launcher's **Properties → Controller** and try **Disable Steam Input**, or pick a gamepad layout.
- Plug the controller in or press a button before opening the launcher, then press any button. Windows only reports a controller after it's been used.

## Pressing Play does nothing

- Steam must be running and signed in. The launcher asks Steam to start the game; if Steam is closed, Windows starts Steam first, which can take a moment.
- Check that the game starts from Steam directly.

## A game crashes with "Ran out of memory"

- Update to **0.1.0-beta.3 or later**. Earlier betas kept too much image data in memory while you played ([#10](https://github.com/ThomsonGaming/Cool-Steam-interface/issues/10)).
- If it still happens with the launcher closed, the game itself is running out of memory. Close other programs, or check the game's own settings and Windows' page file.

## Sign-in problems

| Message | What to do |
|---|---|
| *Couldn't reach Steam* | Check your connection; Steam may be down for maintenance (often Tuesdays). |
| *Steam rejected the Web API key* | Copy the key again from <https://steamcommunity.com/dev/apikey>. It's 32 characters, 0–9 and A–F. |
| *…is private* | Set your profile, game details and friends list to Public. See [[Steam Account|Steam-Account]]. |
| *Saved for this session only* | Windows didn't offer secure storage. The key is kept until you close the app and must be entered again next time. |

The sign-in page opens in your web browser. If nothing appears, check your browser didn't open in the background.

## Store details won't load

The game page says *Couldn't load store details right now* when Steam's store can't be reached. It tries again the next time you open the page (after 30 seconds). Some delisted or private games have no store page at all.

## Windows says "Windows protected your PC"

Test builds aren't code-signed yet. Click **More info → Run anyway**.

## Reset everything

1. Close the launcher.
2. Delete the folder `%APPDATA%\cool-steam-interface`. This removes your settings, saved style, Steam sign-in and key.

## Still stuck?

[Open an issue](https://github.com/ThomsonGaming/Cool-Steam-interface/issues/new) with:
- what you did and what happened
- your Windows version and controller
- a screenshot if you can

**Never post your Web API key.**
