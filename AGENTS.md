# AGENTS.md

- Start with the [document list](docs/README.md). [Browser lanes](docs/browser-lane.md) explains profile and browser
  boundaries, and [iterative release](docs/iterative-release.md) explains the checks.
- This repository builds Planaria itself. Products managed with Planaria are test samples; fix them in their
  own repositories, not here.
- Plan, then apply: nothing that creates cloud resources, spends money or deletes anything runs without the
  owner's yes.
- Credentials stay on the user's machine (system keychain); never in the state file, logs or prompts.
- No real product names, domains or account ids in code or tests; examples are fictional.
- Code copied or adapted from Orca keeps its MIT notice in the file and a row in NOTICE.md.
- TypeScript, Electron + React. A change comes with a test (`pnpm test`), and `pnpm typecheck` passes.
