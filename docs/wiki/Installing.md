## Requirements

- Windows 10 or 11, 64-bit
- **Steam**, installed and signed in
- About 300 MB of disk space

## Install

1. Download the latest setup file from the [README](https://github.com/ThomsonGaming/Cool-Steam-interface#download-windows). It's named like `Cool-Steam-Interface-Setup-0.1.0-beta.3.exe`.
2. Double-click it.
3. Windows may show **"Windows protected your PC"**. Test builds aren't code-signed yet, so click **More info → Run anyway**.
4. Pick a folder (or keep the default) and click **Install**.
5. Leave **Launch Cool Steam Interface** ticked and click **Finish**.

The installer:
- installs for **your Windows user only**, so it doesn't ask for admin rights
- installs to `%LOCALAPPDATA%\Programs\Cool Steam Interface` by default
- adds **Start menu** and **desktop** shortcuts
- adds an entry to **Settings → Apps → Installed apps**

## First launch

1. The launcher opens full screen and finds your Steam library by itself, including games on other drives.
2. It offers **Sign in with Steam**. This is optional; see [[Steam Account|Steam-Account]]. Choose **Skip for now** to start straight away.
3. Press **F11** at any time to switch between full screen and a window.

## Start it from Steam (optional)

To start the launcher from Steam, Big Picture or a Steam Deck:
1. In Steam, choose **Games → Add a Non-Steam Game to My Library…**
2. Click **Browse** and pick `Cool Steam Interface.exe` in the install folder.
3. Click **Add Selected Programs**.

## Update

The launcher checks for updates by itself. See [[Updates]]. You can also install a newer setup file over the top; your settings and sign-in are kept.

> **0.1.0-beta.1** has no update checker. If you have it, download the latest setup file once by hand.

## Uninstall

Use **Settings → Apps → Installed apps → Cool Steam Interface → Uninstall**, or run `Uninstall.exe` in the install folder.

Uninstalling removes the program and its shortcuts. Your settings stay in `%APPDATA%\cool-steam-interface`; delete that folder too to remove everything, including your saved Steam sign-in.

## Portable version

Builds can also produce a portable `.zip`. Unzip it anywhere and run `Cool Steam Interface.exe`; nothing is installed.
