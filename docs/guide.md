# Planaria guide

The complete reference for the desktop app. Start with the [README](../README.md) for a short introduction.

## Start with local checks

1. On the welcome screen, review the detected tools and configuration files. Choose an existing profile
   or enter a name and select **Create and open**. **Local checks** opens automatically. Use the same
   entry in the sidebar to return at any time.
2. Select the services you use, then choose **Read local configuration**. Confirm to check sign-ins in
   this profile and list visible resources. **Show local account** can identify an existing GitHub or
   Google Cloud login on the computer without linking it. **Refresh detection** looks for tools again.
3. Sign in or register from the service row, or use **AI assistance** to ask Claude Code or Codex to
   guide one step. Provider pages open in the Chrome linked to the profile. You handle passwords, verification and consent.
   For GitHub device verification and Google OAuth, review the account in your browser. Planaria
   waits for the provider CLI, then rechecks the account and lists resources. Google also offers
   a second-device option. See the [setup guide](infrastructure.md).
4. After the selected accounts pass, choose **Create a program** or **Import existing program**.
   **Continue anyway** offers the same options without changing any account status. Green means a
   recent account check passed. Project defaults and release readiness are separate decisions.

For a complete multi-service run, open **AI account setup** in the profile sidebar. **Isolated
rehearsal** creates disposable identities and verifies test grants without changing profile connections.
**Real accounts** checks profile logins, then opens registration or authorization for GitHub, Google Cloud
and Cloudflare. You handle identity checks, passwords and consent. Planaria waits for the provider CLI,
reads the resources and proceeds automatically. Choose Claude Code, Codex or a locally installed Ollama
model. Ollama is optional. Planaria never downloads a model or starts a model server. For a rehearsal
without AI, choose **Local simulation**. The [account guide](infrastructure.md) describes handoffs and recovery.

In the **Account workspace**, use **Connect services** for a resumable checklist, or **Resources**
to search recent inventories. Choose a task for step-by-step Skills, API keys, MCP or authorized
browser access. See the [workspace guide](workbench.md).

## Menus and windows

Click **Planaria** at the top left, or use **⌘K** on macOS and **Ctrl+Shift+P** on Windows/Linux.
Search for a command, use the arrow keys and press Enter. **⌘/** or **Ctrl+/** shows shortcuts.
The icons beside installed assistants identify tools. An assistant can still need its own sign-in
in the current profile. You can sign in, switch assistants or continue directly with the service.

Use the top-right controls to close, minimize or maximize a task, terminal, setup panel or in-app
browser. Restore tasks from their tabs, the terminal from the sidebar and dialogs from the bottom
of the window. A minimized authorization panel keeps waiting for the same request.
See [menus and window controls](menus.md).

## Terminal and updates

Choose **Terminal** in the sidebar or press <kbd>Ctrl</kbd> + <kbd>`</kbd> to show or hide the built-in terminal.
Start with the system shell, work inside a profile or open a product for a terminal in its checkout.
**Quick checks** runs each diagnostic in a separate tab, preserving unfinished input.

Open **Update center** from the sidebar or click the version in the footer. Planaria checks for its own
releases and versions of installed developer tools at startup and daily. You can turn this off, run a
manual check, filter by update status or look up Claude Code, Codex, a cloud CLI or an SDK. Review the
command before running an assisted installation. When a safe command is unavailable, use the official
guide in the app. Planaria upgrades require a separate download and restart confirmation.
See [Terminal and update details](updates.md) for supported tools and release requirements.

## Projects and releases

New coding tasks run in fresh git worktrees. The desktop app also manages terminal sessions and
[browser access](browser-lane.md). In a named profile, select a product and open
**Release** for Launchkit readiness, organization setup, approved infrastructure changes, agent work,
repository initialization and CI delivery. See the [release guide](release.md).
`launch.yaml` is Planaria's own launch stack (launchkit).

## Develop

```bash
pnpm install
pnpm dev          # run the app
pnpm test         # unit tests
pnpm typecheck
pnpm qa:accounts  # fresh local test accounts in a real window on macOS or Linux
pnpm qa:menu      # native menus, command search and shortcuts after pnpm build
pnpm qa:enrollment  # isolated three-provider run after pnpm build, add --ollama for local inference
pnpm qa:signin    # simulated assistant login, browser handoff and window controls after pnpm build
pnpm qa:terminal  # isolated terminal walk after pnpm build
pnpm qa:updates   # simulated releases and installers after pnpm build
pnpm qa:mac       # build a versioned DMG and update ZIP, then verify in three languages
pnpm dist:dir     # unpacked app in dist/
pnpm dist:win     # Windows installer; dist:linux makes an AppImage, dist:mac a DMG
```

The Mac DMG is signed and notarized when the repository has the signing secrets. See [the Mac package](mac-package.md).
For a repeatable test cycle, see [account testing and release checks](iterative-release.md).
A test owner can use `pnpm qa:assist` with a specific package. The release check requires a matching
owner-confirmed record and Apple verification. No QA command publishes a release.

**Local** uses the system environment, `~/planaria/workspaces/<repo>/<task>` and `planaria.json` in the
app data folder. Your chosen agent can send prompts and tool results to its provider.

## Publish a product

Select a product and open **Launch guide** to rehearse on this computer, prepare a Cloudflare
deployment or build an Android bundle and store files. Review the target account, requested changes
and checks at each step. You control sign-in, payments, approvals and store submission.
See the [guide](publish.md).

## Interface language

Use the globe beside the theme selector in the status bar to choose **English**, **简体中文**,
**繁體中文** or **System language**. Planaria checks system preferences on startup. It uses the first
supported language, with English as the fallback. The choice is saved in `language.json` in the app data
folder and applied to all open windows without restarting sessions or changing account bindings.

Local idea reports and new starter briefs use the selected language. AI research requests ask for it
when you start a new job. Saved notes, existing research, terminal output, external sites and identifiers
keep their original text. The Chrome extension uses Chrome’s own language preferences.

To exercise switching across two isolated profiles after `pnpm build`, run
`node_modules/.bin/electron scripts/language-smoke.cjs`. See the [Chinese walkthrough](language.md).

## Accounts & connections

In a session profile, open **Accounts & connections** to save a default identity for each service.
GitHub, Google Cloud, Firebase, GA4 and Cloudflare support an approved, read-only inventory check. Open a product's
**Resources**, pick a service and explicitly bind a listed target. Each product keeps its own binding.
Chrome and MCP defaults remain unverified until you check the actual site or server.
See the [account guide](accounts.md).
Use the [infrastructure profile](infrastructure.md) to choose or clear defaults for future products.
The connection checklist leaves these choices alone. **Set it up with me** leads through a first Google Cloud
or GitHub account step by step ([how it works](guided-setup.md)).

## Session profiles

In **Profiles**, click **+**. Choose **Named profile** and select **Create and open**, or choose
**Load Chrome profiles**, select a profile and click **Open session profile**. Switch in the same
window with **All profiles**. Chrome extension pairing is optional for signed-in tab tasks.

Each profile runs Terminal, Codex and Claude Code with the same profile home and separate
configuration directories for each tool. Add repositories in that window. The profile's product list,
worktrees, files and browser lanes live under `<app data>/profiles/<id>/`. Closing and reopening a window
while the app runs preserves its terminals. Quitting ends the processes.

Sign in to each CLI inside the profile and check the active service account before delivery.
Chrome sign-ins stay in Chrome. Open **Accounts → AI & browser** (⌘6 on Mac, Ctrl+6 elsewhere)
to link Chrome to an existing profile, check the Claude Code account and choose the official extension
or a single tab shared through Planaria. Each profile using the official Claude integration needs
its own enabled [Claude in Chrome](https://code.claude.com/docs/en/chrome) extension (1.0.36 or newer).
If it is missing, choose **Install Claude extension**. Planaria checks again when you return.
Confirm the Claude account and organization in that extension before starting a session.
Repeat in a second profile to keep two sign-ins open.
See [two Claude accounts](browser-lane.md#two-claude-accounts-on-one-computer) for the startup
check, its limits and a two-profile test, or [share a signed-in tab](browser-lane.md#personal-chrome-profiles-and-signed-in-tabs).

## Create a product

Choose **New product** under Products to start from a brief. **Add product** still imports an existing
Git repository. Use a named profile for delivery. Local can create and run starters with the system environment.

1. Pick **Landing page**, **Web app**, **JSON API** or **Mobile PWA**. Enter your idea or use the example.
   Review the name and folder slug. Repository, domain and Google project are optional public identifiers.
2. Choose **Starter only** for a local project, or start a detected coding agent to implement the brief.
   The agent can send the brief to its provider. Charges may apply. Keep credentials out of every field.
3. Open **Starter** to build from the brief, run the local tests, start the server or reveal the worktree.
   **Run locally** starts the worktree’s server.mjs on an available loopback port. The terminal prints the URL.
   **Stop session** ends it. Review changes before running code modified by an agent.
4. Choose **Review release** for the bootstrap worktree. Run an offline check, review launch.yaml and commit
   the changes you want to deliver. No cloud resources, remote repositories or deployments are created at bootstrap.

The product lives under the profile’s products folder (Local uses ~/planaria/products). The first commit on main
holds the starter and launch.yaml. The initial build happens on a separate bootstrap worktree. The private
brief is kept only there in .planaria/brief.md, ignored by Git. Other tasks start from the repository’s normal
base revision. Integrate the bootstrap changes before expecting other worktrees to see them. The starter has no
install step and supports npm start and npm test with Node.js 22 or newer. See [release setup](release.md)
for the distinction between local initialization and organization repository creation.

## Discover a product idea

Open **Products → Product ideas** before creating a repository. Capture a hypothesis, search public
GitHub issues or Ask HN, and collect examples and counterexamples. Save a local research brief, optionally
request a public comparison from Codex or Claude Code, then review the development brief in **New product
from idea**. The first choice is **Starter only**. See the [walkthrough](product-ideas.md)
and [sample research report](idea-example.md).

## Product resources and reports

In a named profile, select a product and open **Resources**. Save the public service identifier and choose
an available connection. You can open the service console in Planaria, ask Codex or Claude Code to check one
configured MCP server, or use a built-in action. Review the target and permissions before running a task.
Cloud setup and Release check relevant bindings against the selected checkout.

To count visits with Google and PostHog together, open the launch guide, choose Google Analytics 4 or Google Tag Manager under
**Visit counting**, and tick **Also count with PostHog**. Visitors see one consent bar, and neither service loads before Accept.
With Tag Manager, put the Google Analytics tag in the container; Planaria does not add a second one.

For Google Analytics, choose **Google Analytics 4 → GA4 Data API**, bind the numeric property ID and
the Google user in this profile, then open **Analytics**. You can save a local report preset without
a login. The same page shows a dashboard from GA4 or PostHog. You can add GA4 key events and custom dimensions,
and create a dashboard in your PostHog project. Each read or change lists its details and waits for your approval.
Reading data uses the profile's gcloud identity and a separate one-time approval. No agent receives
the results. See [setup, authentication and local test steps](resources.md).

## Terminal sessions

Switch products or tabs to review concurrent tasks. Running, waiting for input, stopping, stopped, ended
and failed reflect process events and explicit prompts. Waiting is a hint based on shell integration
(OSC 133) and yes/no prompts. A quiet agent can still appear as running.

Planaria keeps the last 512 Ki characters of output per session at most, including up to 20 finished
sessions, in memory until the app quits. A long session can lose earlier screen state. **Stop session**
requests termination. A browser lane stays locked until the process exits. **Resume conversation…** opens
the agent's own history picker in that worktree. Shells open a fresh process. Browser work needs fresh
authorization. Closing a finished tab leaves the worktree and the agent's own history intact.

## Chrome

**New task → Site URL**, service consoles and terminal ⌘/Ctrl-click open supported pages inside
Planaria. Shell commands can still use a linked Chrome profile. **Use separate agent Chrome**
starts a dedicated browser for an explicitly selected task. See the
[local walkthrough and test record](local-walkthrough.md).

Open **Release → Cloud setup** to choose a local, Cloudflare Pages, Vercel or mobile setup, then
edit the service choices. **Review plan** saves the choices locally. **Prepare with AI** can help
resolve missing manifest fields. **Start setup** runs the reviewed steps in the selected checkout.
See the [cloud setup guide](release.md#cloud-setup).

**Open linked Chrome** in the Browser panel opens a personal window. Enable **Use a signed-in Chrome
tab** to let Claude Code or Codex operate one authorized tab
or to share just the selected text. The agent decides what to do and checks the result. Planaria binds
the session and relays its tool requests. See [setup and limits](browser-lane.md#personal-chrome-profiles-and-signed-in-tabs).

Licence: MIT. Parts adapted from Orca are listed in [NOTICE.md](../NOTICE.md).

## Profile setup

Open a saved session profile and choose **Profile setup** in the sidebar. The main Local window
continues to use the system environment. The theme selector in the status bar applies to all Planaria
windows and embedded terminals. External terminal apps retain their own themes.

- **Terminal** selects the embedded terminal or an installed Ghostty or iTerm2 on macOS.
  Choose Zsh, Bash or Fish. New profile shells enable detected Starship, fzf and zoxide integrations,
  plus Zsh suggestions and syntax highlighting where installed. Existing shell configuration files are
  preserved. iTerm2 may ask for confirmation to run the generated profile launcher.
- **Set up with an agent** sends your reviewed prompt to a new agent session. Check the proposed plan
  and approve installations there. Never enter credentials into a prompt.
- **Industry** installs local workflows for software development, infrastructure, data analysis and
  growth operations. Install individually or all four at once.
- **Local skills** finds SKILL.md bundles in the local .agents, .codex and .claude skills directories.
  **Cloud skills** accepts public GitHub owner/repository names, including
  [OpenAI](https://github.com/openai/skills) and [Anthropic](https://github.com/anthropics/skills).
  The chosen revision is pinned while downloading. Only install trusted bundles. Symlinks and hidden
  files are skipped and each skill is limited to 8 MiB and 200 files. A skill is copied into the
  profile's .agents/skills and .claude/skills directories. Existing skills are preserved.
- **MCP servers** also lets other coding tools call Planaria and hand tasks to each other. See [Planaria as an MCP server](mcp.md).
- **MCP servers** accepts public HTTPS endpoints. Use service-specific authorization in the CLI.
  Server names and URLs are stored in setup.json. Keep credentials out of URLs. Changes apply to new
  ordinary Claude Code and Codex sessions. In the profile shell use `planaria-codex` or
  `planaria-claude` to include Planaria's MCP settings.

The agent picker supports Claude Code, Codex, Gemini CLI and OpenCode. Browser tasks require Claude Code
or Codex. Gemini and OpenCode resume the last conversation using their native flags. See
[agent launch and routing](browser-lane.md#agent-launch-and-routing-decisions) for the Chrome
extension setup and shared-login behavior.
