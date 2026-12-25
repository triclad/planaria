# Account workspace

Open a profile in the sidebar or create one in **Local**. **Named profile** keeps the team's tools and sign-ins together. **Chrome profile** also supports optional pairing with an existing Chrome tab. Both use the same Planaria window. **All profiles** returns to the list.

Click an avatar on the far left to switch profiles. Hover to read the name or press Tab to focus an avatar
and Space to select it. A ring and a bar on the left mark your selection, even with the sidebar collapsed.
Numbers distinguish matching initials. Scroll the avatar column for more profiles.

Each switch opens **Local checks** for the selected profile. Finish or stop active setup and close any
minimized browser panel before switching. Ordinary terminal sessions keep running in their original
profile. Switch back and select **Terminal** to return to that session.

## AI account setup

Open a profile and choose **AI account setup** in the sidebar, **Accounts** menu, or **Local checks**. Select any combination of GitHub, Google Cloud and Cloudflare. Firebase and Analytics still require separate permissions.

* **Isolated rehearsal** creates temporary identities, verifies test messages, grants access once and lists sample resources in memory. The app discards the temporary accounts when the run ends. **Local simulation** runs the built-in sequence without AI. Choose an installed assistant to test a model's plan.
* **Real accounts** checks this profile first and reuses verified logins. Choose **Sign in only** if you already have an account elsewhere. **Register if needed** opens registration when a login is missing. Review the selected services and access once before the run. No project, default resource or paid service is created.
* **Run with** supports Codex, Claude Code and compatible models already downloaded to Ollama on this computer. Planaria never installs Ollama or pulls a model. The model gets only service names and allowed steps. Planaria validates the plan and runs the steps. Codex or Claude Code may use your subscription.

When a provider requires you to register, enter a password, verify an email or approve a grant, complete that step on the provider's page. The panel can be minimized while Planaria waits. It returns for the next handoff. Planaria checks the identity and reads resources before marking a service ready. Retry or skip an unavailable service. Stopping leaves completed sign-ins and provider accounts intact. [Detailed steps in Chinese](infrastructure.md).

## Local checks

Every profile opens on **Local checks**. The same entry is in the sidebar. The welcome screen also shows installed tools and possible configuration files before profile creation.

1. Select the services you use. **Refresh detection** checks the tools again. **Show local account** can display the active GitHub or Google Cloud username after confirmation when a system configuration is available. The name disappears after one minute. It is never linked by this action.
2. **Read local configuration** asks to verify existing native sign-ins in the current profile and read available resources. A verified profile session can be linked without a new sign-in. System credentials and other profiles stay separate. A new Firebase or Analytics connection always needs its own approval.
3. Choose **Sign in or register** or select a service in **Help with one service**. Claude Code or Codex can open that service's setup page, request a login or ask you to confirm a check. These tasks do not receive provider pages, account names, passwords or codes. You complete registration, verification and consent.
4. After all selected accounts pass, choose **Create a program** or **Import existing program**. **Continue anyway** shows the same choices with the outstanding checks intact. Green means a recent verified account, even when there are no visible resources or selected defaults. Check publication settings separately.

An installed assistant may need to sign in separately in this profile. If that happens, choose the assistant sign-in button, switch to another installed assistant or continue directly with the service. Assistant sign-in runs in the profile terminal and requires an explicit retry.

Registration and supported consoles use an isolated panel. For [GitHub device verification](https://github.com/login/device), enter the code shown in Planaria on the official page in your browser. Choose **Reopen in browser** if you closed it. The same request stays active until completion, cancellation or timeout. Minimize the panel to keep working. The restore button at the bottom shows progress. Planaria checks the resulting identity and reads visible resources after the CLI completes.

[Google OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies) prohibit app-controlled embedded OAuth. Fresh Google grants open in the browser. For a second device, choose **Sign in on another device** and enter Google's returned code in Planaria. See the [gcloud sign-in instructions](https://docs.cloud.google.com/sdk/gcloud/reference/auth/login).

Open **Account workspace** for API keys, MCP, Skills and full resource lists.
Select **Needs review** to see saved connections that need attention. Choose a service to connect an
existing account or start AI setup for that service alone. **More settings** in the sidebar contains
**Accounts & connections**, **Infrastructure profile**, **Profile setup** and browser settings.

## Connect several services

Choose **Connect services** in the **Account workspace**. Select any combination of Google Cloud,
Cloudflare, GitHub, Firebase and Google Analytics 4. The checklist includes Google Cloud when you
choose Firebase or Analytics. **Review selection** opens the first step without starting sign-in.
Approve each service separately. **Skip for now** leaves other services available. A skipped Google
step leaves Firebase and Analytics waiting until you check the Google account.

**Pause setup** or **Review Skills in workspace** saves your place. **Resume setup** opens it again in
the same profile. Only service IDs, skips and the current step are saved in `connection-plan.json`.
Finishing clears the draft. After an app restart, check saved identities again before using their lists.

## Find an account

Search by service, translated category, public account name, resource or MCP host. Combine a category
with **Sign-in**, **API keys**, **MCP** and **Configured only**. With the last switch off you can find
services that still need a connection. The workspace lists 14 services in six categories.

Select **Resources** to see recent native checks. Enter an account and part of a resource name or ID,
such as `mina handbook`. Every search term must match the same resource and its account or service.
Copy an ID from the matching row. Search and copying use the current profile's local results.
The connection assistant receives status only. It cannot read this list or the paused checklist.

For Google Cloud, GitHub, Cloudflare, Firebase and Google Analytics 4, choose **Check an account**
and **Connect existing account**. Planaria asks you to confirm each service separately. A Skills task
can open that same card for you. Only you can approve a connection. Choose **Edit connection method**
for browser or MCP settings. After connecting, select **Account and resources** and expand **View
resources**. Longer lists can be filtered by name or ID.

If you need a new account, choose **Create a Google account**, **Create a Cloudflare account** or **Create a GitHub account** in the checklist. Complete registration in the provider view. Select **Back to Planaria** and then **Connect the new account** to verify the identity and read its resources. Pause at any time before starting sign-in. Resuming this step never submits credentials or grants access.

Leave defaults blank to inventory your accounts. Even a single eligible destination requires an explicit
choice. A legacy project that the release tools cannot use is marked **View only**. GitHub lists
repositories separately from the owner for new repositories. The workflow permission is optional for
account setup. Connect Google Cloud before Firebase or Analytics. Choose an API quota project for GA4
and, if needed, for Firebase. This choice does not set a Google Cloud default. Change the API quota project independently or
choose **Clear default** to stop future products inheriting a target. New Cloudflare sign-ins
request account and user details only. The publishing guide requests Pages access separately. Existing product bindings
stay in **Resources** when you edit a default. See the [connection guide](infrastructure.md).

A saved identity, stored credential or configured endpoint is only a configuration record. Native
account checks cover GitHub, Google Cloud, Firebase, Google Analytics 4 and Cloudflare. A successful
check shows what that identity could read at that moment. Its in-memory result expires after 15 minutes.
A changed MCP endpoint needs a new binding. Check the actual identity with the provider when using
a browser or MCP.

In a named profile, **Web review** saves the expected public username so you can check it in the
extension later. It gives no access to the browser and cannot be adopted as a product binding.
When you start a website task without a saved account, **Save and return to tab permissions**
brings you back to that task. A separate confirmation is still required to share the tab.

## Pick a goal

Start with a service or open **Skills library** and choose a goal first. Selecting **Review in
workspace** shows the service and the built-in steps without starting a session. These Skills are
bundled instructions. **Manage other Skills** opens the profile catalogue for optional installations.

| Task | What AI can do in Planaria | What you do |
| --- | --- | --- |
| Check an account | Read the method and status, request one read-only check for a saved native identity, open the account panel | Check the identity, sign in and approve or decline the read |
| Set up an API key | Check whether a key exists and open its settings | Enter a PostHog key or choose a Google Play service account JSON file. For a Cloudflare domain token, choose a live site and complete the check in its website guide |
| Connect an MCP server | Open the server list or the service editor with MCP selected | Check the host, add a trusted HTTPS endpoint, authenticate and save the binding |
| Review access on a website | Open the tab permission panel for the selected service | Verify the account and authorize the specific tab in Chrome |

Use the manual action to open the same settings yourself. To use AI, sign in to Claude Code or
Codex in this profile, select it and choose **Let AI operate**. The provider may bill each request.
Connection tasks use a one-shot CLI session with restricted tools. The agent needs a version supporting
Claude Code's restricted print mode or Codex's ephemeral exec mode. A profile that relies on custom
CLI configuration may need a normal CLI sign-in first. Never paste a password, key or pairing code
in the chat.

The session shows the latest action reported by Planaria. **Back to workspace** returns to the
selected task. An exit code describes the CLI process. Confirm the result in the service panel.

## Website handoff

1. Save the expected public account identifier and open **Review tab permission**. Compare it with
   the signed-in identity on the provider site. Stop if they differ.
2. Follow **Set up the Chrome extension** in that profile. Create a one-time code and enter it in the
   Planaria extension on the intended tab within five minutes. Confirm the account and origin there.
3. Start the separate tab session in Planaria. It can read visible headings and eligible controls,
   scroll and request clicks. Review each target in the extension. Text entry is disabled for this
   task. Page labels may be sent to the selected AI provider. Keep sensitive pages private.
4. Stop the session or disconnect the tab to end access early. The grant lasts at most 15 minutes.
   Changing the binding, returning to the profile list or closing the workspace revokes the bridge.
   Reopen the task for a new grant. A provider redirect to another origin requires a new check.

The extension checks the tab and site. The person verifies the identity inside the website. A
matching site alone cannot establish who is signed in. For broader, separately authorized browser
tasks in a product see [Browser access](browser-lane.md).

## Implementation and local checks

The main process resolves the profile from the sending renderer. Each embedded profile has its
own Electron partition. The profile process retains ordinary terminal sessions, but its workbench
bridges close when its renderer is released. The GUI bridge checks the active session, task and
account revision. It returns status fields and waits for the renderer to acknowledge panel opening.
It has no tool to enter credentials, save a binding, grant website access or make a purchase.

The GUI and browser bridges have different one-time credentials. The browser bridge accepts only
`snapshot`, `scroll` and `click`. Codex receives a temporary [per-tool configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
for the selected loopback server. Planaria and the extension enforce the owner's decisions at the
point of action. Claude Code uses strict MCP configuration and disabled built-in tools. Ordinary
product sessions keep their own configuration.

Run the following from the repository root on a Mac or Linux desktop.

```sh
pnpm typecheck
pnpm test
pnpm build
node scripts/workbench-walk.mjs /tmp/planaria-workspace-shots
```

The walk drives an Electron window with temporary profiles, invented accounts, a stand-in CLI and
a local extension protocol fixture. It checks manual and AI navigation, the separate tab session,
profile isolation, a narrow window and three languages. Pass the packaged executable as the second
argument to check a local build. No model account, paid service or real website is needed for this walk.
