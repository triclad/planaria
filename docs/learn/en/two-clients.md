---
title: Two clients, two Claude accounts
description: Each profile signs in to its own Claude and checks the Chrome window at startup.
kind: tutorial
---
Client A and client B each have a Claude account. The goal is to keep both open, each in its own Chrome.

## Before you start

- Follow [the first tutorial](first-profile.md) twice, with two different Chrome profiles.
- Both Claude accounts need a paid subscription. The official extension does not connect with an API key alone.

## 1. Sign in to Claude Code in profile A

Open **AI & browser** and choose **Sign in** on the Claude Code row. The page opens in the linked Chrome, and you complete it there.

## 2. Install the Claude extension

![The message for a missing extension](../../../site/docs/img/en/missing.webp "Sample accounts. Without the extension, no Chrome task is sent.")

Choose **Install Claude extension**, install it in the Chrome that opens, then sign in to it with the same Claude account and organization. Planaria checks again when you return.

## 3. Check and link

Choose **Check and link this account**. Planaria asks first, then has Claude open one local check page. That request may use your plan.

- The right window opens: the match is saved and you can start.
- Another window opens, or ten minutes pass: this session stops.

## 4. Repeat in profile B

Click B's initials on the far left and do the same with B's account. A's sessions keep running.

![Windows and processes](../../../site/docs/img/en/links.webp "Sample profiles. Every window and process shows whose it is.")

The link icon below the initials opens **Windows & processes**, a list of what is open for each client. Turn on **Chrome follows the profile** to bring the matching Chrome right behind Planaria whenever you switch.

## What it cannot do for you

- Planaria cannot see which account is signed in to the extension. It checks the window that opened at startup and the identity of Claude Code.
- Check the account on the website yourself before you let AI act.

> Verification status: wrong windows and changed organizations were tested with simulated accounts. The full check with two real subscriptions running together is not finished.
