# Browser lanes: one Chrome per product, bound to the agent session

[Local checks](infrastructure.md) works without Chrome or its extension. Sign-in and registration use
an in-app panel where supported. The AI can request a step, but the panel grants no page access to
the AI. GitHub device verification and fresh Google OAuth grants open in a browser. Google also
offers a second-device option. The request stays in Planaria, which checks the result when the CLI
completes. Opening that page does not pair the tab with an agent. The Chrome options below are separate tasks.

## Personal Chrome profiles and signed-in tabs

Claude Code or Codex plans the task, chooses each browser action and verifies the result. Planaria
launches that CLI and supplies MCP tools for the browser access the owner selected. There are no
site-specific action sequences in the extension.

| Browser choice | Agent access |
| --- | --- |
| [Account workspace](workbench.md) website review | Separate consent for one tab, visible labels, scroll and individually approved clicks. No text entry |
| Site URL in a normal task | Opens a supported URL in Planaria. No page access is granted. |
| Use separate agent Chrome | Browser and file tools in the product's dedicated Chrome |
| Signed-in tab, **Let the agent operate this tab** | Headings, controls, scroll and individually approved clicks and text entry in one personal tab |
| Signed-in tab, **Share selected text only** | A single read-only selection via `read_selection` |

1. In an existing profile choose **AI & browser → Link Chrome**. For a new profile you can also
   choose **Chrome profile → Load Chrome profiles** in the main window. Planaria lists existing `Default` and
   `Profile N` directories in stable Chrome's standard location. It uses display names and optional emails
   from `Local State`. If access is denied, use **Choose Chrome folder…** and select the default folder.
   If the OS still denies access, use **Named profile → Create and open** and open Chrome manually.
2. Choose **Open session profile** for a listed profile. In that window, select **Add product** and
   choose a Git repository. The **Browser** panel has **Open linked Chrome** for a listed profile.
   Check the site's actual account, which can differ from the prefilled Chrome email, and click
   **Save email** for this product.
3. Enable **Use a signed-in Chrome tab**. Expand **Set up the Chrome extension**
   and click **Show extension folder**. In that Chrome profile open `chrome://extensions`, turn on
   Developer mode and choose **Load unpacked**. Select the folder Planaria showed. The development
   build produces it at `out/extension`. Reload the extension after rebuilding it.
4. Choose the agent and tab permission. Enter the HTTPS site URL and task. Choose **Create one-time
   code** and copy the code. In selection mode, highlight up to 12,000 characters of non-form text in
   the main frame. On that tab click the extension, paste the code and check the product, site and
   signed-in account. Only use codes from your own Planaria app. Never share secrets.
5. Approve the connection or selection. Start the agent in Planaria. For live operation, keep the
   extension window open. Review the target and any proposed text before clicking **Allow once**.
   **Decline** refuses that request. **Disconnect tab**, closing the controller or stopping the session
   revokes access. The agent may send tool results to its AI provider and retain them in its history.

### Profile boundaries

The main window lists saved profiles. Each profile has a stable ID and its own renderer and partition.
Selecting an avatar on the far left switches profiles in place. The ring and edge bar mark the current
profile, even when the sidebar is collapsed. **All profiles** opens the list. Finish a pending sign-in
or close its browser panel before switching. Terminal,
Claude Code and Codex share that profile's working environment. Each CLI keeps its own conversations
and sign-in flow. The profile sets a private home, shell history path and configuration paths for Codex,
Claude Code, GitHub CLI, AWS, Azure, Google Cloud, Docker and Kubernetes. It omits parent credentials
and agent sockets. On POSIX systems, `BROWSER`, `GH_BROWSER`, `open` and `xdg-open` in a Profile shell
route a single HTTPS URL or loopback HTTP preview to the linked Chrome. In the embedded terminal,
⌘/Ctrl-click opens supported links in Planaria. OSC 8 links also ask you to confirm the origin.
For linked Chrome, the main process checks the current Chrome directory and email (including an
unsigned profile), then pins both the data root and profile directory. Missing metadata, a mismatched
identity and unlinked sessions fail closed. Load the updated profile again after a Chrome account change.
The Local shell uses your system environment. Custom PATH overrides, explicit system commands such as
`/usr/bin/open`, independent clients and OS-level computer control can bypass this routing. Check the
browser and service identity before granting access. The helper is disabled inside a dedicated browser
or shared-tab agent task.

Planaria stores profile metadata, an optional Claude identity digest and a random Planaria extension
installation ID in `profiles.json`. The first
approved connection pairs that installation with one session profile. Named profiles rely on the owner
to select the correct Chrome window for this step. When the Chrome email is known, the extension also
checks the primary Chrome account locally. Reinstalling the extension can change the installation ID
and block reconnection. A site can have multiple accounts, so confirm the active site account each time.

Profile data lives in `<app data>/profiles/<id>/`, including `home/`, `workspaces/`, `files/` and
`browser-lanes/`. The paths below describe **Local**. Profiles use branches named
`planaria/<id>/<task>`. Linked worktrees still share Git objects, repository settings and hooks.
On macOS each named profile has a keychain of its own at `home/Library/Keychains/planaria.keychain-db`,
where CLIs save their sign-ins. Its random password is encrypted by the system and kept with the profile's
secrets. Planaria never links, changes or resets your login keychain. If a system dialog offers **Reset To
Defaults**, choose **Cancel**. If the profile keychain cannot be opened, Planaria refuses a new assistant
sign-in and leaves the file as it is.

Processes run under the same OS user and may access other files or keychains. Use
separate OS users for a security boundary. Planaria does not copy Chrome cookies into CLI credentials.

### Windows and processes follow the profile

The link icon below the avatars opens **Windows & processes**. Every window and process belongs to one profile and
carries its colour: the main window, pages inside it, the linked Chrome, task browsers, terminals, AI sessions and
external terminals opened from Planaria. The number on an avatar counts what is running there. Choose **Open** to go
straight to a session of any profile.

Switching the profile changes the main window and the pages inside it. With **Chrome follows the profile** on, the
linked Chrome window also comes to the front, right behind Planaria. It is off by default. Chrome's command line can
raise a window only by opening a page in it, so each Chrome keeps one small marked tab. Later pages find that tab and
close themselves. The page comes from Planaria on `127.0.0.1` and reads nothing from the browser.

A running process keeps the accounts it started with and is never moved to another profile. It is marked when the
same assistant signed in again through Planaria, or when another Chrome was linked, after it started. A sign-in typed
into a terminal by hand is not detected. Programs started outside Planaria are not listed. The list shows other
profiles by name only, without addresses or paths.

### Two Claude accounts on one computer

Use two different Chrome **profiles**. Two windows belonging to a single Chrome profile share its
extension sign-in. The Chrome sync email, the Claude login and the account on a website are three
independent identities. Planaria never reads the official extension’s private storage.

1. Open profile A and go to **Accounts → AI & browser** (⌘6 or Ctrl+6). Use **Link Chrome** to
   select an existing Chrome profile. The selector is the only screen that lists other profiles’
   Chrome addresses. A link preserves the Planaria ID, project list, CLI directories and files.
2. Select **Sign in** on the Claude Code row. The terminal runs `claude auth login` in this profile.
   When it exits, Planaria refreshes `claude auth status --json`. The CLI must report the expected
   configuration directory, a direct Claude subscription login, email and organization ID. If this
   information is unavailable, check `/status` and use **Update center** to check the installed CLI.
   [Claude Code’s multiple-account instructions](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts)
   describe the separate `CLAUDE_CONFIG_DIR` used for each login.
3. Open **Official extension**. If the extension is missing, choose **Install Claude extension**.
   Confirm installation in the linked Chrome profile. Use **Extension settings** for a disabled
   installation. Version 1.0.36 or later is required in each Chrome profile. Planaria checks again
   on return. If Chrome is still saving the change, use **Check again**. Sign in to the extension
   with the same Claude account and organization as the CLI. The
   [official integration](https://code.claude.com/docs/en/chrome) requires a supported plan and
   organization policy. API keys and setup tokens alone cannot connect. Planaria does not rewrite
   the system native messaging registration, select a vendor connection or change the Chrome default.
4. Choose **Check and link this account**. The extension connects only to a Claude Code with the same account
   and organization, so a page it opens in the linked Chrome shows that all three belong together. Planaria saves
   the match only then. A different account later needs **Check and replace the saved account**.
   Planaria compares a digest over the profile ID, normalized Claude email and organization ID.
   **Start and check window** separately asks permission to send one Claude request. It can use
   plan quota. Cancel to keep the binding without opening a session.
5. After approval, Planaria opens a short-lived local marker in the linked Chrome profile, then
   starts an interactive `claude --chrome` session with a fixed request to open a second local URL
   using only the extension. Complete any first-use prompts in the terminal. Wait for **Chrome
   window matched at startup** before giving further instructions. If needed, use `/status` to
   check the organization and `/chrome` to choose a connected browser or reconnect. If the native
   extension cannot connect, use **Planaria controls** for a tab that you explicitly share.
6. Leave A running. Switch via the left avatar to profile B, link a different Chrome profile and
   repeat with the other account. On return, use **Open running session**. Closing a session stops
   that process. Changing Chrome requires an idle profile and clears both saved matches.
   Close and reopen any external profile terminals after a link changes.

**Installation check.** After checking that the Chrome profile still belongs to this link, Planaria
looks up the [official extension](https://chromewebstore.google.com/detail/claude/fcoeoabgfenejglbffodgkkbkcdhcgfn)
in that profile’s `Secure Preferences` or `Preferences` and compares its registered version with the
installed manifest. It checks the Web Store flag and disable flags without writing Chrome files.
Only installation status and version reach the UI. A leftover folder, an unpacked copy, a different
Chrome profile or a Planaria extension pairing cannot authorize a Claude request. If the metadata
cannot be confirmed, Planaria withholds the request. Installation does not establish a live
connection. Check the account in the extension and use `/chrome` for connection status.
The app checks the installation again before the usage prompt, after approval, before CLI launch
and before reporting a successful startup. Changing versions requires a fresh review.

The first page has 20 seconds to confirm its path-scoped, temporary HttpOnly cookie. The URL sent to
Claude contains a random path, never the cookie, the setup link, a login or a project. The second page
can check the cookie but cannot set it to a matching value. A wrong profile, a three-minute timeout or
a failed identity recheck stops the new session. The server listens only on loopback and closes after
the check, on cancellation or on session exit. This is a startup check for accidental misrouting.
It cannot identify which human or extension opened the link, distinguish two windows sharing a
Chrome profile, validate a website login or constrain later browser changes. Check the site account
before acting. An ordinary Planaria-managed tab task keeps the official Claude extension disabled.

**Installed but no browser appears.** Check `/status` in the profile’s Claude session and the
account and organization in the extension itself. Use `/chrome` to choose or reconnect the browser.
On first use, Claude Code may register its native messaging host. If Chrome was already open, save
work in every Chrome profile before restarting Chrome. Follow
[Anthropic’s connection troubleshooting](https://code.claude.com/docs/en/chrome#troubleshooting)
if the integration remains unavailable. A local installation check cannot confirm that registration
or an organization’s policy. Keep the task stopped if you cannot verify the intended window.

**Reproduce the checks.** After `pnpm build`, `pnpm qa:browser` exercises the selector, native menu,
PTY sign-in, missing and disabled extensions, updates, account switch, rejection and organization
change in an isolated desktop. It captures the store and settings destinations, uses synthetic
registration data and a fixture CLI, and declines the usage prompt. Unit tests exercise two
simultaneous loopback checks and stop a mismatched session. For live acceptance, use two authorized test subscriptions and
separate Chrome profiles. Run A and B together, verify the matching banner in each, and ask each
one to open a separate harmless test page with a unique label. Confirm the labels in their respective
profiles. Repeat after switching back and after restarting. Record only the result and versions.
Do not export cookies, API keys, terminal transcripts or account identifiers.

### Live tab controls

The [activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
grants temporary access when the user invokes the extension. The controller pins the original tab ID and
checks its HTTPS origin including port. It also checks that origin in the top frame before every action.
Switching tabs never redirects commands. The profile list is optional. The extension cannot verify the
site account, so the owner must check it. Only one controller can operate a tab at a time.

- `snapshot` returns visible headings and eligible controls with temporary references. It omits field
  values, full HTML and link destinations. A page can still display sensitive text in a heading or label.
- `scroll` moves the page. The agent must take a fresh snapshot to obtain new references.
- `click` and `fill` require individual owner approval. The extension rechecks the node, label, link
  destination and visibility before dispatch. A stale reference fails. These tools support a subset of
  same-origin links, buttons and plain text fields. They exclude submit controls, password fields and
  known sensitive labels. Labels cannot reveal every side effect of a site's scripts. Check each action.
  The agent is instructed to leave submitting, paying, creating resources, deleting and publishing to you.
- There is no arbitrary script, selector, credential, cookie or debugger tool. The extension does not
  sandbox the agent's own shell or other tools. The separate product browser remains available for file tasks.

Pairing uses a five-minute one-time code on a random loopback port. The extension controller and the
agent get different temporary keys. The agent key is passed via environment. Planaria keeps the data
in memory and excludes keys and page content from the state file and launch arguments. Tool requests
expire in 45 seconds. The bridge closes on disconnect, lost controller heartbeat, session stop or exit,
or after 15 minutes. Revocation cannot undo an already dispatched action or retract prior tool results.

## Separate agent Chrome

An agent (Claude Code, Codex) that has to act on a signed-in site (a store console, an analytics admin, an
ad account) is usually told "use Chrome". With several Chrome profiles open, the agent's browser tool picks
whatever Chrome it finds, or Chrome's default profile, and acts on the wrong account.

## Design

Planaria supplies a product browser only when **Use separate agent Chrome** is explicitly selected.

1. **One Chrome per product, in a Planaria data folder.** `<app data>/browser-lanes/<product>/chrome-data`.
   The user signs in once in that window; the sign-ins stay in that folder. **Open agent Chrome** starts it like any
   Chrome, without a port, because Google may refuse a sign-in in a browser that a program can control. A task
   closes that window and opens it again with a port. If the last task's window is still open, Planaria asks before it
   closes it, and never while an agent works there (`src/main/browser/chrome-window.ts`).
   Planaria refuses Chrome's own data folders.
2. **Chrome picks the port; the data folder proves it.** Planaria starts Chrome with
   `--user-data-dir=<lane folder> --remote-debugging-port=0`. Chrome then writes
   `<lane folder>/DevToolsActivePort` (port, browser websocket path). The lane counts as running only if the
   browser at that port has that websocket path, so Planaria never attaches to another browser. A fixed port
   cannot be proven this way: Chrome writes no `DevToolsActivePort` when the port is fixed (checked with
   Chrome 160), and anything could be listening there.
3. **The session gets only that browser.**
   - Claude Code: `claude --mcp-config <app data>/browser-lanes/<product>/claude-mcp.json --strict-mcp-config -- <prompt>`.
     The file is outside the product repo (nothing to commit, no project-trust prompt), and
     `--strict-mcp-config` drops the user's other MCP servers, including other browser tools.
   - Codex: `codex -c 'mcp_servers.planaria_browser.command="npx"' -c 'mcp_servers.planaria_browser.args=[…]' -- <prompt>`.
     Codex still loads the user's own `mcp_servers`; there is no strict switch, so the prompt names the one
     tool to use. (`-c` is marked deprecated in codex-cli 0.178 but still applied; the alternative is a
     `--profile` file in `$CODEX_HOME`.)
   - The server is `chrome-devtools-mcp@1.16.0 --browserUrl http://127.0.0.1:<port> --usageStatistics=false`.
4. **Account check before acting.** The prompt makes the agent open the site, print
   `PLANARIA_ACCOUNT: <email>`, and stop with `PLANARIA_STOP: account mismatch` if it is not the account set
   for the lane. Planaria reads that line from the session output and shows ✓ or ✗ on the session tab.
   It also tells the agent not to sign in, sign up, submit, pay, publish or accept terms.
5. **One session per lane.** `<lane>/lane.lock` holds the session; a second browser task on the same product
   is refused until the first session ends. A lock whose process is gone is taken over.
6. **Binding is visible.** Each session tab shows its product's Chrome port and expected account.

## Files: no folder picking by hand

Downloading, saving and uploading used to stop at a system file dialog. A lane removes the dialog.

- **Product folder.** `~/Planaria/<product>/` with `store-assets/` (screenshots, icon, privacy policy …),
  `builds/` and `downloads/<YYYY-MM-DD>/`, plus `planaria-files.json`: which files each kind means
  (`store-screenshots` → `store-assets/screenshots/*.{png,jpg,jpeg}`, `android-build` → `builds/*.{aab,apk}` …)
  and where each kind of download goes (`*.csv` → `reports/`, `*.pdf` → `documents/`). The user can edit it.
- **Downloads.** Before the lane's Chrome starts, its preferences point downloads at the product's
  `downloads/` folder with "ask where to save" off (covers downloads the user starts by hand). During a
  browser task, `planaria_files` sets `Browser.setDownloadBehavior` (saved under a temporary name in the
  hidden `downloads/.incoming/`), waits for `Browser.downloadProgress: completed`, and files the download by
  the rules under its own name (`sales.csv`, `sales-2.csv` …). `set_download_folder` gives a task its own
  subfolder of the day's folder.
- **Uploads.** `planaria_files` intercepts the file chooser on every page of the lane
  (`Page.setInterceptFileChooserDialog`), so the agent clicks the site's upload button and no Finder window
  opens; `attach_file` then fills that chooser (`DOM.setFileInputFiles`) with a kind or paths.
- **The hard rule.** A file reaches a website only through `attach_file`, and only from inside the product
  folder: paths are resolved through symlinks, and anything outside, hidden (`.env`, `.git` …) or not a
  regular file is refused. The browser tool's own `upload_file` is switched off for the session
  (Claude Code `--disallowedTools mcp__planaria_browser__upload_file`, Codex
  `mcp_servers.planaria_browser.disabled_tools=["upload_file"]`) and `file://` pages are refused
  (`--fileNavigations=false`).
- **Not covered by the guard.** The agent's own shell can still read files and type their contents into a
  page; that is the agent's sandbox, not the browser's.
- **Still needs a person.** A site that saves through the browser's "Save as" picker (File System Access
  API, `showSaveFilePicker`) or that only takes files dragged in from Finder. The prompt tells the agent to
  stop and say which file and folder it needs.
- `planaria_files` is a small MCP server built into the app (`out/main/planaria-files.js`), started with the
  app's own Electron binary as Node (`ELECTRON_RUN_AS_NODE=1`), so no separate Node install is needed for it.

## Local verification on macOS

A temporary Electron environment exercised two profile windows and six concurrent terminal processes.
The installed agents ran with `--version`. Checks covered profile homes, cross-window access denial
and terminal replay after reopening a window. A simulated Chrome identity API exercised a mismatched
account and a successful pairing. A simulated Chrome scripting API ran the actual extension
function in a fixture page. The test covered approval, refusal, changed controls, text entry, clicks and
disconnection. The stable Chrome lane tests ran with separate temporary data folders. The desktop
app initially lacked access to the personal Chrome directory. Selecting the default directory with
**Choose Chrome folder…** allowed both loading and refreshing the profile list. Loading the extension
in a personal Chrome profile and using a real signed-in agent turn still need verification.

## What was verified (Linux cloud container, Chrome for Testing 160.0.8195.19)

| Check | Result |
| --- | --- |
| Lane Chrome starts on its own folder with port 0, writes `DevToolsActivePort`, is recognised and reused | yes (headless and headful under Xvfb) |
| Two lanes = two Chromes, two ports, separate sign-ins | yes: a cookie "sign-in" per lane; each lane's page showed only its own account |
| The exact MCP server from the Claude Code config file attaches to lane A and reads lane A's signed-in account | yes (MCP client running the configured command: `new_page`, `take_snapshot`) |
| The Codex override resolves to the lane's server | yes: `codex mcp get planaria_browser -c …` shows the lane command and port |
| `--profile-directory` + new `--remote-debugging-port` while Chrome already has that folder open | no new port; Chrome prints "Opening in existing browser session." and the command exits |
| Default data folder + `--remote-debugging-port` | branded Google Chrome 158 (Linux CI, with a window) opens no port and prints "DevTools remote debugging requires a non-default data directory. Specify this using --user-data-dir."; Chrome for Testing still opens it, as Google says |
| Windows (CI, `windows-latest`, the runner's Google Chrome, headless) | lane starts, is recognised and reused, closes over CDP; upload from the product folder fills the chooser; outside file refused; download filed by rule; PowerShell try-script starts and reuses a lane and sets Chrome's download folder |
| Upload: the browser tool clicks the site's upload button, `planaria_files` fills the chooser from the product folder, no dialog | yes (chrome-devtools-mcp click + `planaria_files` over stdio; the page received both screenshots) |
| Upload of a file outside the product folder, via a symlink, or hidden | refused |
| Download during a task lands in `downloads/<date>/` and is filed by rule (`*.csv` → `reports/`) | yes |
| Download started with no tool attached (headful) lands in the product's `downloads/` with no dialog | yes, from Chrome's preferences |
| Codex accepts `disabled_tools` for the browser server | yes (`codex mcp get`) |
| Claude Code / Codex running a real turn through the lane | not run: neither is signed in inside the container |

## Windows

The design is the same on Windows; the code takes care of the differences.

| Area | On Windows | Status |
| --- | --- | --- |
| Lane data folders | `%APPDATA%\Planaria\browser-lanes\<product>\chrome-data` (Electron's userData) | same code |
| Chrome's own folders refused | `%LOCALAPPDATA%\Google\Chrome[ Beta│ Dev│ SxS]\User Data`, Chromium; compared case-insensitively, either slash | unit tests (simulated win32 paths) + Windows CI |
| Finding Chrome | Program Files, Program Files (x86), then the per-user install in `%LOCALAPPDATA%` | unit test + Windows CI |
| Port and `DevToolsActivePort` | same (`--remote-debugging-port=0`, file in the lane folder) | Windows CI with the runner's Google Chrome |
| Starting the MCP browser tool | `cmd /c npx …` (npx is `npx.cmd`, which needs cmd.exe) | config generated; not run by an agent |
| Upload guard | `realpath.native` resolves symlinks and junctions; case-insensitive comparison; `.lnk`/`.url` shortcuts and NTFS streams (`file.png:x`) refused; UNC and other drives are "outside" | unit tests + Windows CI (real Chrome upload) |
| Hidden files | dot-files are refused; the Windows "hidden" attribute is not read | gap |
| Download names | Windows-invalid characters replaced, reserved names (`CON`, `NUL` …) prefixed | unit test |
| Lock file | `lane.lock` with `wx` open and a process check; works on NTFS | Windows CI |
| Try-script | `scripts/browser-lane-try.ps1` (PowerShell 7) | Windows CI starts a lane and reuses it |
| Planaria's terminal | 0.1 runs agents in a POSIX login shell (`$SHELL -l -c`) | **not Windows-ready**: needs PowerShell/cmd, a separate change |

**Claude Code and Codex on Windows.** Both run natively on Windows; Codex recommends its native Windows
sandbox by default and WSL2 when the work needs Linux tools. Run the agent natively when it drives a lane:

- **Agent in WSL2, Chrome on Windows.** In WSL2's default NAT networking a Linux process cannot reach a port
  that Windows bound to `127.0.0.1`; with `networkingMode=mirrored` in `%UserProfile%\.wslconfig`
  (Windows 11 22H2+) it can. Chrome's debugging port listens on `127.0.0.1` only.
- **Uploads from WSL2.** `DOM.setFileInputFiles` takes paths as Chrome (Windows) sees them, so
  `planaria_files` must run on Windows (e.g. started as a Windows program through WSL interop), not with
  Linux paths. Not built or tested.
- **Codex's sandbox network.** Some Codex permission modes run without network access; whether that blocks
  its MCP servers from reaching `127.0.0.1` was not tested.

Sources: [WSL networking](https://learn.microsoft.com/en-us/windows/wsl/networking),
[Codex on Windows](https://learn.chatgpt.com/docs/windows/windows-sandbox).

## Known gaps

- A real Claude Code or Codex turn through a lane has not run anywhere yet (neither CLI is signed in in the
  cloud container).
- Branded Google Chrome with real sign-ins: Windows CI covers branded Chrome headless with no sign-in,
  Linux CI the default-folder refusal. The macOS lane tests used temporary profiles without sign-in.
- The guard covers what the browser sends. An agent's own shell can still read a file and type its
  contents into a page.
- Sites that save through `showSaveFilePicker` or only take files dragged from Finder/Explorer need a person.
- `planaria_files` intercepts file choosers only while a browser task runs; when the user works in the lane
  window by hand, the normal system dialog opens.

## To try on a Mac

On Windows use `pwsh scripts/browser-lane-try.ps1 <name>`.

`scripts/browser-lane-try.sh <name>` (from the repository root) starts a lane Chrome with downloads set to
`~/Planaria/<name>/downloads`, writes the Claude Code config (browser tool + `planaria_files`) and prints the
`claude` and `codex` commands bound to it.

## Agent launch and routing decisions

[Orca's launch catalog](https://github.com/stablyai/orca/blob/ff1c8603dcd8d7fccd7d4467b8dc54875c042d5b/src/shared/agent-launch/catalog/tui-agent-config.ts)
selects per-agent prompt delivery. Its [browser profiles](https://github.com/stablyai/orca/blob/ff1c8603dcd8d7fccd7d4467b8dc54875c042d5b/docs/site/content/docs/browser/profiles.mdx)
use an embedded browser. Planaria keeps the personal session in Chrome.

| Request | Route |
| --- | --- |
| Start a coding session | Login shell and PTY in the selected profile, with a per-tool interactive prompt argument |
| Open an HTTPS page or loopback preview in a linked profile | Planaria supplies the `open_in_profile` stdio MCP tool to ordinary Codex and Claude Code launches. The launcher rechecks the directory and Chrome email before starting Chrome. |
| Read or act on a signed-in tab | Choose a browser task and pair the Planaria extension. The opening tool and optional remote servers are omitted from this task. |
| Start an interactive Claude session with its own Chrome check | Use **AI & browser → Official extension**, review the account and approve one startup request. |
| Use a vendor extension manually | Open **Browser → Chrome extensions** in the profile window. Follow the listing and approve installation in Chrome. Vendor connections are managed independently. |

[Claude Code](https://code.claude.com/docs/en/chrome) supports `--chrome` and choosing a connected
browser with `/chrome`. [OpenAI's desktop browser integration](https://learn.chatgpt.com/docs/chrome-extension)
uses a browser extension and computer access. The desktop extension and the
[Codex CLI MCP configuration](https://developers.openai.com/codex/mcp) are separate entry points.
We found no documented per-launch switch on either CLI that binds the vendor extension by a Chrome
directory. For ordinary linked sessions outside the explicit official extension flow, Planaria passes
`--no-chrome` to Claude and provides its own MCP
configuration. Codex may still have other configured tools. The tool can request a window, but it cannot
force the model or a shell command to choose it, verify the final tab or prove a site's active account.

### Two Chrome profiles sharing a vendor login

Use one Planaria profile per Chrome directory. The first share opens a temporary loopback verification page in
the linked Chrome directory. Keep that page open, switch to the signed-in site in the same profile
and approve the extension there. Its [tabs query](https://developer.chrome.com/docs/extensions/reference/api/tabs)
checks the local verification page using the existing loopback permission. The marker and one-time
code travel separately. A matching primary email alone is insufficient. Named profiles have no directory
to launch and require manual first pairing. Later shares check a per-installation ID in
[extension local storage](https://developer.chrome.com/docs/extensions/reference/api/storage).
Treat this as a guard against selecting the wrong window, not protection against a malicious local client.
Never forward the verification page, codes, or personal browser data between profiles.
