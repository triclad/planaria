# Contributing

1. Open an issue first for anything larger than a small fix. Describe who has the problem and what they do today.
2. Branch from `main`, make one change and add a test for it. Issues marked **good first issue** are small and explained.
3. Run `pnpm typecheck` and `pnpm test`. For browser or account changes also run `pnpm build` and `pnpm qa:browser`.
4. Open a pull request and fill in the template.

The rules in [AGENTS.md](AGENTS.md) apply to people and agents. Examples use fictional names and
`example.invalid` addresses. Never add credentials, account ids, terminal transcripts or real customer data.
Tests must not use your own accounts or spend money.

Tutorials and cases live in [docs/learn](docs/learn/README.md). Change both languages, then run
`node tools/site-docs/build.mjs`. By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).
