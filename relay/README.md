# Sign-in relay

A small Cloudflare Worker at `connect.planaria.dev`. It lets people connect a social account with one click, using Planaria's own
app at each network. It holds the app secrets, keeps no sign-ins, logs nothing and never sees a post. The steps are described at the
top of [worker.mjs](worker.mjs). The tests in `tests/growth.test.ts` run this code against stand-ins for the networks.

A network is open as soon as its secrets are set. Until then Planaria shows **Not open yet**.

| Network | Register at | Return address | Secrets | Before other people can use it |
| --- | --- | --- | --- | --- |
| Bluesky | nowhere | `/callback/bluesky` | `BLUESKY_KEY` (a private P-256 JWK with a `kid`) | nothing |
| X | console.x.com, type Web App | `/callback/x` | `X_ID`, `X_SECRET` | X charges this app for every post of every user: set a spending limit |
| LinkedIn | linkedin.com/developers, products “Share on LinkedIn” and “Sign In with LinkedIn using OpenID Connect” | `/callback/linkedin` | `LINKEDIN_ID`, `LINKEDIN_SECRET` | nothing known |
| YouTube | Google Cloud, client type Web application, YouTube Data API on | `/callback/youtube` | `YOUTUBE_ID`, `YOUTUBE_SECRET` | Google's app verification |
| Threads | developers.facebook.com, Threads use case | `/callback/threads` | `THREADS_ID`, `THREADS_SECRET` | Meta's App Review; before that only testers of the app |
| Instagram | developers.facebook.com, Instagram use case, “API setup with Unified login” with a configuration | `/callback/instagram` | `INSTAGRAM_ID`, `INSTAGRAM_SECRET` (the app's main ID and secret), `INSTAGRAM_CONFIG` (the configuration ID) | Meta's App Review; before that only testers of the app |

`STATE_KEY` is a long random value that signs what passes through the browser. Set each secret with `wrangler secret put`, never in a
file. Deploying needs the owner's yes.
