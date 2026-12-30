# The Mac package: signing and notarization

macOS opens a downloaded app on a double click only when it is signed with an Apple **Developer ID** and
**notarized** (checked by Apple). `scripts/pack-mac.mjs` does both when the secrets below exist, and builds a
package for testing when they do not.

| Secrets | Package | Artifact |
| --- | --- | --- |
| All five | Signed, hardened runtime, app and DMG notarized, tickets stapled | `planaria-mac-dmg` |
| None | Ad-hoc signed. macOS blocks the first launch. Not for the website | `planaria-mac-dmg-not-notarized` |
| Some, or one that looks wrong | No package. The log names the secret, never its value | none |

`pnpm dist:mac` builds, `pnpm check:mac` checks: signature, hardened runtime, entitlements and, when notarized,
both tickets and Gatekeeper's verdict on a copy marked as downloaded. The `build-mac` workflow uses the same
checks inside `pnpm qa:verify` before running the packaged account tests. The macOS `walkthrough` runs
`pnpm check:mac` directly. See [account acceptance and release checks](iterative-release.md) for the package
manifest, owner approval, website handoff and rollback. Both Mac workflows start by hand or from a label.

## In-app upgrades

The build produces a DMG for installation and a matching ZIP for [Squirrel.Mac](https://www.electronjs.org/docs/latest/api/auto-updater#macos).
The ZIP contains the same signed application, including its stapled ticket on release builds. Keep both files,
`mac-package.json` and `SHA256SUMS` together. The verifier checks the ZIP's SHA-512, size, application
signature and `app.asar` against the tested copy. Only an installed Developer ID build can request the
native Mac updater. An ad-hoc preview remains useful for checking versions and assisting with external tools.

A release owner should exercise the signed transition on a clean Mac with a disposable profile. Install a
previous signed version that supports this feed, confirm the update in the app, and verify that the new
version opens with the same profile and repository. Repeat with the feed paused before restart, and verify
the old installation remains usable. The simulated release walk does not perform this OS replacement.

## Secrets

Repository › Settings › Secrets and variables › Actions. Only the packing step receives them. They never go in a chat,
an issue or the repository.

| Name | Value |
| --- | --- |
| `MAC_CERTIFICATE_P12` | The **Developer ID Application** certificate exported as `.p12`, as text: `base64 -i Planaria.p12 \| pbcopy` |
| `MAC_CERTIFICATE_PASSWORD` | The password chosen during that export |
| `APPLE_API_KEY_P8` | The whole text of `AuthKey_….p8` |
| `APPLE_API_KEY_ID` | The key's 10-character Key ID |
| `APPLE_API_ISSUER` | The Issuer ID above the list of keys |

- Only the team's **Account Holder** can create the certificate: Xcode › Settings › Accounts › the team › Manage
  Certificates › **+** › Developer ID Application. Control-click it › Export Certificate. A team can have five, so reuse it.
- An Admin creates the key: App Store Connect › Users and Access › Integrations › App Store Connect API › **Team Keys**.
  The **Developer** role is enough. An individual key does not work for notarization. The `.p8` file can be downloaded once.
- Whoever has the `.p12` and its password can sign software as the company. Keep one copy in a password manager. If it
  leaks, revoke the certificate. If the key leaks, revoke the key.

## Entitlements

`resources/entitlements.mac.plist` lists what the hardened runtime must allow. Add one only with a reason here.

| Entitlement | Why |
| --- | --- |
| `cs.allow-jit` | Electron's JavaScript engine compiles code while it runs |
| `cs.disable-library-validation` | Planaria runs products' tests, servers and publishing tools with its own binary as Node. Their native modules are signed by others |
| `automation.apple-events` | Commands and agents in a terminal can ask to control another app. macOS still asks the person each time |
| `device.audio-input` | Local dictation captures the microphone after the user selects a local model and presses the microphone control |

`NSMicrophoneUsageDescription` explains the microphone prompt. The app requests audio only.
Embedded websites and product previews have separate sessions that deny media access.
Camera access remains disabled.

Claude Code, Codex, shells and Chrome are separate programs with their own signatures, so these limits do not apply to them.

## Launchkit inside the app

`pack-mac.mjs` first runs `pnpm build:launchkit`: a program and its libraries in
`Planaria.app/Contents/Resources/launchkit`. Building it needs Python 3.11 or newer that also runs on older Macs, from
python.org or `actions/setup-python`. The pack stops on Homebrew's, which only runs on the macOS it was built on.
`PLANARIA_PYTHON` names another one. The step that fetches the packages does not see the signing secrets.

A workflow in another repository needs one step more than before, ahead of `node scripts/pack-mac.mjs`:

```yaml
- uses: actions/setup-python@v5
  with: { python-version: '3.12' }
```

Nothing has to be signed by hand. electron-builder signs every program and library inside the app with the same
certificate, timestamp, hardened runtime and entitlements, deepest first:

- `launchkit/launch`, the program itself
- `launchkit/_internal/Python.framework` (or `libpython3.12.dylib`), Python
- `launchkit/_internal/**/*.so` and `*.dylib`: Python's own modules, OpenSSL, cryptography, cffi, charset-normalizer

`pnpm check:mac` proves it: each of them carries the signature, and `launch` runs from inside the signed app. Launchkit
needs no entitlement of its own. Terraform is not in the app; it is fetched from HashiCorp on first use and checked against
a fixed checksum.

## Moving from a test package

macOS treats the ad-hoc and the signed app as different apps. The first launch after the change can ask once for access
to “Planaria Safe Storage” in the keychain, where the saved keys are.
