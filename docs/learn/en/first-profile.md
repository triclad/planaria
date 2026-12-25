---
title: Set up your first client profile
description: Create a profile, link Chrome and check the accounts. That client's sign-ins stay there from then on.
kind: tutorial
---
Use one profile per client. Think of it as a drawer: the terminal, the AI assistant, the cloud accounts and Chrome for that client all come out of the same one.

## Before you start

- A Mac with Google Chrome.
- A Chrome profile for this client. Add one from the avatar at the top right of Chrome.
- Claude Code or Codex if you want help from AI. Planaria works without them.

## 1. Create the profile

Open Planaria, enter the client or project name under **Named profile** and choose **Create and open**.

![The Local checks screen of a new profile](../../../site/docs/img/en/local-checks.webp "Sample screen. Each row shows whether the tool is installed and the account signed in.")

## 2. Link Chrome

Choose **AI & browser** on the left, then **Link Chrome**. Pick this client's Chrome profile and choose **Link and open**.

![Choosing a Chrome profile](../../../site/docs/img/en/choose.webp "Sample accounts. Each Planaria profile links a different Chrome profile.")

From now on, sign-in, sign-up, payment and service consoles open only in this Chrome. Without a link, Planaria asks for one first. It does not fall back to your default browser.

## 3. Check the accounts

Go back to **Local checks**, select the services you use and choose **Read local configuration**.

Green means an account was just checked. Yellow means you still need to sign in or install a tool. Ignore services you do not need and choose **Continue anyway**.

## How you know it worked

- The client's initials appear on the far left.
- Under **AI & browser**, Google Chrome shows **Profile available**.

> A profile prevents mix-ups. It is not a security boundary: all profiles run as the same system user.

Next: [Two clients, two Claude accounts](two-clients.md)
