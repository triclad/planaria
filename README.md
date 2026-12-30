<h1><img src="resources/icon.png" alt="" width="48" valign="middle" /> Planaria</h1>

[简体中文](README.zh-CN.md)

**One profile per client for your AI agent, your browser and your cloud accounts.**

Planaria is a desktop app for developers who work for more than one client. Each profile keeps its own
Claude Code or Codex sign-in, its own linked Chrome profile and its own GitHub, Google Cloud and Cloudflare
configuration. When Claude Code starts in Chrome, Planaria checks that it opened the right window.

![AI & browser in the profile Day studio, with its Chrome profile and Claude Code account](site/docs/img/en/organization.webp)

> **Status: preview.** There is no public download yet. Pictures show fictional accounts unless they say otherwise.
> You can run it from source on a Mac today. Sign-in through a linked Chrome passed our simulated checks; we have not yet
> repeated a real launch with it.
>
> [Nightly builds](https://github.com/triclad/planaria/releases) include source archives and SHA-256 checksums. See the [terminal workbench](docs/terminal-workbench.md) for the new workflow.

## What it does

<table>
<tr><td width="42%">

### Link the right Chrome

Each profile links one Chrome profile. Sign-in, sign-up, payment and console pages open only there. Without a link,
Planaria asks for one and opens nothing.

[Set up your first profile →](docs/learn/en/first-profile.md)

</td><td><img src="site/docs/img/en/choose.webp" alt="Choosing a Chrome profile for Day studio" /></td></tr>
<tr><td>

### Keep two clients open

Switch from the left edge. Terminals and AI sessions keep running in the profile you leave, with the accounts they
started with.

[Two clients, two Claude accounts →](docs/learn/en/two-clients.md)

</td><td><img src="site/docs/img/en/links.webp" alt="Windows and processes, listed under the profile they belong to" /></td></tr>
<tr><td>

### Stop before the wrong task

A missing or disabled extension, another account or a different window stops the start and tells you why.

[See an example →](docs/learn/en/case-wrong-account.md)

</td><td><img src="site/docs/img/en/missing.webp" alt="A Chrome task held back because the Claude extension is missing" /></td></tr>
<tr><td>

### Publish, update, go back

Rehearse on your computer, then publish to Cloudflare after you confirm the address and account. A domain is optional.

[One real launch, with timings →](docs/learn/en/case-real-launch.md)

</td><td><img src="site/docs/img/en/rehearsal.webp" alt="A finished rehearsal in the launch guide" /></td></tr>
</table>

**You approve.** Passwords, verification codes, payments and consent stay with you. Creating cloud resources and
deleting anything needs your yes.

Planaria runs the Claude Code or Codex you installed, with your own subscription. It does not include or
resell AI usage. A profile is not a security boundary: all profiles run as the same system user.

## Run it from source

You need Node 22, pnpm 10 and Git.

```bash
pnpm install
pnpm build:launchkit
pnpm dev
```

## Documentation

| I want to | Read |
| --- | --- |
| Follow a tutorial | [Six tutorials](docs/learn/README.md) |
| See it used | [Three cases](docs/learn/README.md#cases) |
| Look up a feature | [Guide](docs/guide.md) |
| Find another page | [All documents](docs/README.md) |

## Community

[Get help](SUPPORT.md) · [Contribute](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

**The name.** A planarian is a *triclad*, a flatworm whose gut has three branches that meet in the middle. Each Planaria
profile has three as well: your AI agent, your browser and your cloud accounts. Planaria is made by
[Triclad](https://github.com/triclad).

Licence: [MIT](LICENSE). Parts adapted from Orca are listed in [NOTICE.md](NOTICE.md).
Planaria is an independent project and is not affiliated with Anthropic, OpenAI, Google, GitHub or Cloudflare.
