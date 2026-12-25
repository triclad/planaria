# Guided setup: Google Cloud and GitHub

One button, **Set it up with me**, leads a newcomer from no account to an account that works. It stands on the Google
Cloud and GitHub cards of the infrastructure page, and where a release page says what is still missing.

## The model

| Thing | What it is |
| --- | --- |
| Guide | Google Cloud (9 steps, the last one only for a product) or GitHub (5 steps) |
| Step | One thing to do now, and who does it: the person, Planaria after a yes, or the AI and the person together |
| Change | The exact list of what an official tool would make, its cost and how to undo it. A yes counts for that list only |
| Setup window | A Chrome with its own data folder, for this profile only |

A step is done when the official tool says that its result is there. Planaria keeps no record of clicks, only which
steps were left for later (`guided.json`). So a guide can be closed at any time, and it goes on where the account is.

## Tool or browser

Whatever `gcloud` and `gh` can do, they do: projects, billing link, interfaces, service account, permissions,
repository. It is exact, it can be shown before it happens, and it does not break when a page is redesigned. The browser
is for what has no command: signing in, terms, the card, the Google Analytics user list, a new GitHub organisation.

`gcloud` and `gh` commands were compared with the help of the real programs. The service account has no key file.

## Who touches the browser

Google may refuse a sign-in in a browser "controlled through software automation"
([help page](https://support.google.com/accounts/answer/7675428)), and Chromium started with
`--remote-debugging-port=0` tells every page that it is automated (measured with Chromium 156). Planaria does not hide
that. The setup window is open in one of two ways, never both:

- **Yours.** Started like any Chrome. Every sign-in happens here, and nothing can control the window.
- **With the AI.** Closed and opened again with a debugging port. The sign-ins are still there. If a page asks for a
  sign-in after all, Planaria switches back by itself and says so.

A product's own agent Chrome works the same way: **Open agent Chrome** is for the person's sign-in, a task reopens it.

GitHub allows no accounts made by automated means, so the sign-up page is the person's alone.

## What the AI may do

The coding agent of the profile (Claude Code or Codex) gets eight small tools from a local server with a one-time key,
and no shell, files or web. It sees the names of headings and controls on the page of this step. It does not see what is
typed into fields, and long numbers are blanked out. One rule, `verdict` in `domain/guided.ts`, decides every press:

| On the page | Rule |
| --- | --- |
| Links and menus of the same site | It may press them |
| Anything else on the Analytics page | It asks, the person answers in Planaria, and Planaria presses exactly that |
| Terms, payment, sign-up; every button on the terms, card and organisation pages | It circles the place and explains. The person presses |
| Passwords, codes, cards; deleting or removing | Never |
| Text fields | Only a value from Planaria itself, such as the service account's address |

The text of these pages goes to the agent's provider. The screen says so. Without an agent, every page has written steps.

## Tried and not tried

- **Tried:** `node scripts/guided-walk.mjs` walks both guides in the real window, in both kinds of Chinese. Stand-ins are
  `gh`, `gcloud`, the provider pages (marked as simulated), Chrome (the same engine inside Electron), the agent and the
  person. After the Google guide the packed Launchkit, the real one, reads the `launch.yaml` that the guide changed and
  starts a plan as its service account. The plan ends at Google's door, because the sign-in is made up and the test machine
  has no way to Google. `PLANARIA_APP` walks a packed Planaria.
  `tests/browser-lane.test.ts` reads and presses a setup page in a real Chrome where one is installed.
- **Not tried:** any real account, the real pages, a real agent on them, and macOS or Windows windows. The names of
  buttons on Google's pages change; an unknown name always falls on the careful side.

## Limits

- The service account becomes an owner of the products' project, because the release tool manages everything there. The
  screen says so before the yes.
- The manual delivery workflow wants a protected branch. GitHub's free plan has none in private repositories.
- New permissions can take minutes at Google. The last check waits up to about a minute and a half, then says so.
