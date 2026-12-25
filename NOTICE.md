# Third-party code

Planaria follows the technical design of [Orca](https://github.com/stablyai/orca) and adapts a few small
parts of it. Orca is MIT licensed:

> MIT License — Copyright (c) 2026 Lovecast Inc.
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the "Software"), to deal in the Software without restriction, including
> without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
> following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial
> portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
> LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
> EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
> IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
> USE OR OTHER DEALINGS IN THE SOFTWARE.

| Planaria file | Adapted from (Orca at `7fa08e51`) |
| --- | --- |
| `src/main/agents/catalog.ts` | `src/shared/agent-launch/catalog/tui-agent-config.ts` (Claude and Codex rows: detect command, argv prompt, `--` separator) |
| `src/main/workspaces/worktrees.ts` | `src/main/git/worktrees/creation/worktree-add.ts`, `src/shared/git/refs/git-default-base-ref.ts` (base ref order, `--no-track` branch from a commit, recorded base) |
| `src/main/agents/catalog.ts` | Orca at `ff1c8603`, `src/shared/agent-launch/catalog/tui-agent-config.ts` (Gemini CLI and OpenCode interactive prompt modes) |

Each of those files says so at its top.

## Local QR codes

The renderer bundles the following MIT-licensed browser libraries. The permission notice and warranty
disclaimer above apply to both.

- `qrcode` — Copyright (c) 2012 Ryan Day
- `dijkstrajs` — Copyright (C) 2008 Wyatt Baldwin. All rights reserved.

## Launchkit and the Python inside it

`vendor/launchkit` is NGMOB's own Launchkit, copied from its repository; its README says from where and what was left out.
Installers carry it packed with Python and the packages below. All of them allow use inside a product that is sold. Their
texts go along in the app's `launchkit/licenses` folder, which is what those licences ask for.

| Part | Licence | What it asks for |
| --- | --- | --- |
| google-auth, requests | Apache-2.0 | The licence text; for requests also its NOTICE (Requests, Copyright 2019 Kenneth Reitz) |
| cryptography, with OpenSSL inside | Apache-2.0 or BSD-3-Clause; OpenSSL: Apache-2.0 | The licence texts |
| ruamel.yaml, urllib3, charset-normalizer | MIT | Copyright and licence text |
| idna, pycparser, pyasn1, pyasn1-modules | BSD | Copyright and licence text |
| cffi | MIT-0 | Nothing |
| certifi | MPL-2.0 | The licence, and where the source is: https://github.com/certifi/python-certifi (used unchanged) |
| Python and the libraries in it | PSF-2.0 and those listed in its licence text | The licence text and copyright |
| PyInstaller's start-up program | GPL-2.0 or later with an exception | Nothing for the packed result: "without any restriction coming from the use of those files" |
| PyInstaller's run-time hooks | Apache-2.0 | The licence text |

GNU readline and gdbm (GPL) are never packed; `scripts/pack-launchkit.mjs` checks that.

Planaria does not carry Terraform. It downloads HashiCorp's own release to the owner's computer when the owner approves it.
