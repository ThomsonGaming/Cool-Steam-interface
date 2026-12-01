Signing in is **optional**. Without it the launcher shows the Steam account that's signed in on your PC (name and avatar) and your installed games.

## What signing in adds

- Your real **profile picture, name and online status**
- **Every game you own**, not just installed ones, with an **Install** button
- Real **playtime** and **last played** times
- **Friends online**, and what they're playing
- **Achievement progress** on game pages

## Sign in

1. Choose **Sign in with Steam** (on first launch, or from your avatar / **Account** in the Guide).
2. A Steam sign-in page opens **in your normal web browser**. Sign in there as usual; Steam Guard and saved logins work normally.
3. When the browser says **Signed in**, close the tab and go back to the launcher.

**The launcher never sees your password.** You only ever type it on Steam's own website (`steamcommunity.com`). The launcher just receives your public Steam ID, and checks with Steam that it's genuine.

## Add your Web API key

Steam only gives your games and friends to apps that use a personal **Web API key**. The launcher asks for yours right after you sign in. It takes about a minute:

1. Choose **Open Steam key page** (or go to <https://steamcommunity.com/dev/apikey>) and sign in.
2. For **Domain name** enter anything, for example `localhost`. Accept the terms and click **Register**.
3. Copy the 32-character key, go back to the launcher and **Paste** it (or press **Ctrl+V**).
4. Choose **Save key**. The launcher checks the key with Steam before saving it.

Your key is **stored encrypted on your PC** (Windows protects it for your user account) and only ever sent to Steam. No key is built into the app.

> Treat the key like a password. Don't share it or post it in an issue. You can revoke it at any time on the same Steam page.

## Private profiles

Steam only shares information that your privacy settings allow. If something is private, the launcher tells you and offers a **Steam privacy settings** button. To see everything, set these to **Public** at <https://steamcommunity.com/my/edit/settings>:

| Setting | Needed for |
|---|---|
| My profile | name, avatar, status |
| Game details | owned games, playtime, achievements |
| Friends list | friends online |

## Manage your account

Open your avatar in the top bar, or **Account** in the Guide / Control center:

| Button | What it does |
|---|---|
| **Refresh** | reload your profile, games and friends now (they're loaded when the launcher starts) |
| **Change API key / Remove API key** | replace or delete the saved key |
| **Steam privacy settings** | opens Steam's privacy page in your browser |
| **Switch account** | sign in with a different Steam account |
| **Sign out** | forgets your Steam ID and key |
