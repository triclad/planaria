# Planaria as an MCP server

Claude Code, Codex, Gemini CLI, OpenCode and other MCP clients on your computer can call Planaria. Through it they can hand
work to each other: Codex can ask Claude Code to build something, and Claude Code can ask Codex to review it in the same worktree.

## Switch it on

Open **Profile setup → MCP servers** and tick **Allow calls to** this profile. It is off by default, and each profile has its
own switch and its own address. Then:

- New Claude Code and Codex sessions in that profile have it at once.
- For a tool in your own terminal, copy its line from the same page and run it once.
- For Gemini CLI or OpenCode inside Planaria, run their line once in a Planaria terminal.

Planaria must be open to answer. macOS and Linux only for now.

## What a tool can do

| Tool | What it does | Asks you first |
| --- | --- | --- |
| `status` | Products, worktrees, installed coding tools, service states and handed tasks | No |
| `start_task` | Starts another coding tool on a task, in a new worktree or one you already have | Every time |
| `read_task` | Waits for the state and the result of a task | No |
| `report_result` | Gives the result of a handed task back | No |
| `read_dashboard` | Reads a product's GA4 or PostHog numbers | Every time |

A task runs in a normal session that you can watch, answer and stop. A handed task can hand on once more, and at most four are open together.

## What it cannot do

- Publish, buy, delete, change an account or open a signed-in tab. There is no tool for it.
- Read keys or account names. `status` leaves them out.
- Decide for you. If you decline, the caller is told so and nothing starts.

Numbers you allow a tool to read go to that tool and to the AI provider behind it. The name in the question is what the calling
program says about itself. Any program that runs as you on this computer can start the connection, so read the task before you approve it.

## How it works

Each tool starts the profile's `bin/planaria-mcp`, which speaks MCP over standard input. It passes calls to the open window
through a socket file that only your user can open. There is no network port and no key. Code: [bridge](../src/main/bridge).

```sh
pnpm exec vitest run tests/bridge.test.ts
pnpm build && node_modules/.bin/electron scripts/bridge-smoke.cjs
```
