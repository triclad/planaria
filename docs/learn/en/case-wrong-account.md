---
title: The account changed. See it, then decide
description: A demonstration with fictional accounts. What the app shows when Claude Code is signed in to another organization.
kind: example
---
This is a feature demonstration. The pictures show the real app window. The accounts, the organizations and Claude's answers are test data.

## The situation

Day studio is a client profile. In the morning, Claude Code was signed in to the organization sun studio. In the afternoon, somebody signed in to hills studio in the same profile.

If nobody notices, the next task runs as the other organization.

## What the screen shows

![Claude Code signed in to another organization](../../../site/docs/img/en/organization.webp "Fictional accounts. The Claude Code row shows the current organization, hills studio, as not confirmed.")

- **No account linked yet:** as in the picture, you see the current account and organization, marked **not confirmed**.
- **Another account already linked:** you see **This is a different account or organization**. Planaria does not reuse the old match.

## Then you decide

- Wrong sign-in: choose **Switch sign-in** and change back.
- The organization really changed: choose **Check and replace the saved account** to save the new match.

## What it does not cover

If you change the account by hand in a terminal, a session that is already running may not be marked. Planaria also cannot see who is signed in to a website. Look at the top right of the page before you act.
