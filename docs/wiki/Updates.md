## How updates work

- **When it checks:** about 4 seconds after starting, then every 6 hours. It does this quietly.
- **When there's an update:** a message says which version, and **Update to …** appears in the Guide / Control center.
- **Installing:** choose **Download and install**. The launcher downloads the new setup file, shows progress, and **checks its SHA-256 checksum**; if the download doesn't match exactly, it isn't run. Then choose **Install now**. The launcher closes, the installer runs, and your settings and sign-in are kept.
- **Checking yourself:** choose **Check for updates** in the Guide / Control center.

## Where updates come from

The launcher reads a small file on this repository's **`main`** branch:

```
https://raw.githubusercontent.com/ThomsonGaming/Cool-Steam-interface/main/downloads/latest.json
```

It lists the newest version, its download address, size and SHA-256 checksum, and release notes. The launcher only downloads installers over **https** from GitHub's own servers.

## Notes

- **Installed app only:** updates can only be installed in the installed Windows app (not the portable zip or a build run from source). Those show the update, and you download the new setup file by hand.
- **No downgrades:** the launcher only offers versions newer than yours.
- **0.1.0-beta.1** has no update checker, so download the latest setup file once by hand.

## If the check fails

| Message | What to do |
|---|---|
| *Couldn't reach the update server* | Check your internet connection, then **Try again**. |
| *Update information isn't available* | The update file couldn't be found (for example while the repository is private). Download the setup file from the README instead. |
| *The download didn't match its checksum* | The file was damaged on the way. Try again later. |

## For maintainers: publishing an update

1. Bump `version` in `package.json` (for example `0.1.0-beta.4`).
2. Run `npm run release:win -- "What's new in this version"`.
3. Commit the changed `downloads/` folder and `package.json`, and merge into **`main`**.

Installed copies pick it up on their next check.
