# The Windows and Linux packages

| File | For | Why this format |
| --- | --- | --- |
| `Planaria-Setup-<version>-x64.exe` | Windows 10 and 11 | One double click, no questions, no administrator password. Then the app opens by itself |
| `Planaria-<version>-amd64.deb` | Ubuntu 22.04, Debian 12, Mint and later | Puts Planaria among the apps and brings Git along. Its AppArmor rule lets Chromium's sandbox run on Ubuntu 24.04 and later |
| `Planaria-<version>-x86_64.AppImage` | Fedora and other distributions | One file, nothing to install |

`pnpm dist:win` and `pnpm dist:linux` build them; neither publishes anything. Build Linux on Ubuntu 22.04: the terminal's
native part and Launchkit then also run on newer systems. Both need Python 3.11 or newer on the building machine, for
Launchkit; the owner's computer needs none.

`scripts/check-contents.mjs` stops a package, on every system, that carries more of the repository than the app itself, or
whose code still shows names, comments or lines of the source. The code is minified (`electron.vite.config.ts`) and
Launchkit goes in without its explanations. That makes the app hard to read, not impossible: anyone can unpack an Electron
app, and texts and method names stay. Nothing secret may be in it.

## Desktop updates

The [Update center](updates.md) reads the website's per-platform release data. Generate only the intended
platform's fragment from the accepted files. Set `PUBLIC_DOWNLOAD_FOLDER` to their direct first-party HTTPS
directory, including the trailing slash.

```sh
node scripts/desktop-updates.mjs windows dist "$PUBLIC_DOWNLOAD_FOLDER"
node scripts/desktop-updates.mjs linux dist "$PUBLIC_DOWNLOAD_FOLDER"
```

Each command prints JSON. It does not publish or edit the website. The Windows installer must carry the
publisher signature configured in `resources/app-update.yml` for in-app replacement. Keep unsigned builds
out of that channel. For Linux, keep the Deb and AppImage entries together at the same version.

Before making a release available, check the hosted bytes against the generated digests and test installation
on each corresponding system with a disposable profile. Check a prior install, cancellation, restart and
profile preservation. Withdrawing a release should stop replacement even after the download has completed.
After reviewing the public links in `site/release.json`, run `node scripts/mac-download.mjs site/release.json`
to validate the desktop update entries and the separate Mac acceptance record.

## Tried on clean machines

The `packages` label on a pull request starts `.github/workflows/packages.yml`. It builds the packages, then
`scripts/packages/try-windows.ps1` and `try-linux.sh` install each one the way its owner does, open it, run
`scripts/installed-walk.mjs`, install over it and remove it. One Windows and one Ubuntu machine also run the whole
walk from idea to launch. Pictures and results are in the run's `result-…` artifacts.

On Ubuntu 24.04 and later the AppImage runs without Chromium's own sandbox, because it cannot bring an AppArmor rule; use
the `.deb` there. On Fedora, Debian and Ubuntu 22.04 the AppImage keeps it.

Not covered: a real coding agent (a small program stands in for it), a person's own Windows 10 or 11 on Intel or AMD
(the machines are Windows Server and Windows 11 on ARM, where keys from the operating system could not be tried), Wayland, KDE, and Linux on ARM. Debian and Fedora run in
containers, so their own kernels are not covered.

## Differences from the Mac

- Windows and Linux start a second copy of an app. Planaria's second copy hands over to the open window and ends.
- Electron's menu would take Ctrl+W and Ctrl+R from the terminal, so only zoom and full screen keep their keys.
- Copy and paste in the terminal: Ctrl+C (with text selected) and Ctrl+V on Windows, Ctrl+Shift+C and Ctrl+Shift+V on Linux.
- A new Windows computer has no Git. Planaria says so, and finds it without a restart once it is installed.
- The first command in Windows PowerShell can take half a minute, once per computer, while it lists every command. Profiles share
  that list, so only the first one waits.
- Removing the app keeps products and settings: `%APPDATA%\Planaria` and `~/.config/Planaria`, and the products
  themselves in the folder `planaria` in the person's own folder.

## Signing

Neither package is signed. Linux does not ask for it when a file is opened directly. Windows does:

- SmartScreen stops a downloaded unsigned installer with "Windows protected your PC". The person can go on through
  **More info › Run anyway**. The warning starts afresh with every unsigned version.
- Smart App Control, on some Windows 11 computers, blocks an unsigned program without that choice.

See Microsoft on [SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) and
[signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options). The website has to
say it as long as it is true. A signature does not end the SmartScreen warning at once; it lets the reputation grow
across versions.

### Ways to sign the Windows installer

Prices and rules as the providers' own pages gave them on December 22, 2026.

| Way | Cost | What the owner does | Result |
| --- | --- | --- | --- |
| [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) | About US$9.99 a month | Azure subscription, company check (1 to 30 business days), a check of the owner's ID | Signed on CI. Its guide lists Singapore companies; Microsoft's [overview](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) still names fewer countries |
| [SSL.com OV](https://www.ssl.com/products/software-integrity/code-signing/ov/) with [eSigner](https://www.ssl.com/products/software-integrity/signing-service/) | US$129 a year plus from US$15 a month | Company check (3 to 5 days) and a phone call | Signed on CI |
| [Certum in the cloud](https://shop.certum.eu/standard-code-signing-in-the-cloud.html) | From EUR 209 | Company documents | Signs through its own app, harder on CI |
| [Microsoft Store, MSIX](https://learn.microsoft.com/en-us/windows/apps/publish/faq/get-started-with-the-microsoft-store) | [Free for companies](https://blogs.windows.com/windowsdeveloper/2026/05/07/publish-to-microsoft-store-as-a-company-now-with-free-registration-and-faster-onboarding/) | Developer account, company check, store review | Microsoft signs, no warning. Needs an MSIX package and does not help the download on the website |

An EV certificate costs more and no longer skips the SmartScreen warning. electron-builder signs with Azure through
`win.azureSignOptions`; the three credentials belong in the repository's secrets, never in a chat or the repository.
