---
title: One real launch, update and rollback
description: Done on 25 December 2026 with the packaged app and a real Cloudflare account.
kind: real
---
This is our own launch test, not a customer story. The product was a small site of 6 files and 5 KB. No simulated service was used.

## Result

| Step | Time | Who |
| --- | --- | --- |
| Create a web product | 1.6 s | Planaria |
| Change it and rehearse locally | 1.2 s | Planaria |
| Break a test on purpose, see it stop, repair it | 0.6 s | Planaria |
| Prepare the Cloudflare tool | 12.9 s | Planaria |
| Sign in, confirm, version one goes live | 249.4 s | The owner signs in and confirms |
| Replace it with version two | 20.6 s | The owner confirms |
| Go back to version one | 14.2 s | The owner confirms |

The longest step was a person signing in to Cloudflare. After each launch, Planaria compared every file at the public address. It also confirmed that the source could not be reached from the web.

![A finished rehearsal](../../../site/docs/img/en/rehearsal.webp "The same step with a sample product. The launch itself ran with the Chinese interface.")

![The version history](../../../site/docs/img/en/history.webp "The same step with a sample product. After going back, version one is marked as live.")

## What it taught us

- **Sign-in opened in the wrong place.** It used the default browser, which may hold another account. It now opens only in the linked Chrome, and stops if none is linked.
- **Buying a domain looked required.** It is now marked optional, stays closed and can be skipped.

## What it does not prove

- We have not repeated a real launch since sign-in moved to the linked Chrome.
- It was one small site on one computer. It says nothing about how long a large site takes.

Try it yourself: [Publish a website](publish-site.md)
