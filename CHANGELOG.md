# Changelog

## Unreleased

- Added: **Windows & processes** lists every window, browser, terminal and AI session under its profile, marks the ones
  whose sign-in or Chrome link changed, and jumps to any of them. Optionally the linked Chrome follows the profile.
- Changed: the Claude account is linked by a real window check. The checkbox for confirming it by hand is gone.
- Fixed: the window check now waits ten minutes, so the first-run questions of Claude Code no longer use it up.
- Fixed: on macOS, Claude Code could not save its sign-in inside a profile ("Couldn't save your login"), and the
  system could offer to reset the keychain. Each profile now has a keychain of its own.
- Added: while GitHub or Cloudflare waits for you to verify an address, **Find verification email** opens the linked
  Chrome at that service's messages. Planaria does not read the mailbox.
- Added: **Open new accounts** covers all 14 services. Each shows the cost and what to have ready, opens the official
  signup page in the linked Chrome, finds the confirmation email and remembers the step. You sign up and pay yourself.
  Services Planaria cannot check are linked as unverified.
- Fixed: signing in to publish a site, and the pages for buying a domain, opened inside Planaria, where none of your
  sign-ins exist. They now open in the profile's linked Chrome.
- Changed: sign-in, sign-up, payment and service console pages open only in the Chrome that is linked to the profile.
  Without a link nothing opens; Planaria asks you to link Chrome first and keeps your progress. The system's default
  browser is no longer used.
- Changed: buying a domain is marked **Optional** and stays closed until you ask for it. You can skip the step and take
  it up again later.
- Added: `pnpm qa:real` launches a real site through the packaged app. The release check now also walks an idea to a
  public site, a domain purchase and the first Google and GitHub setup, with stand-ins for the outside services.
- Added: licence, contribution and security pages, issue forms and a launch kit.
- Added: six tutorials and three cases in English and Simplified Chinese, on the site and in `docs/learn`. Each case says
  whether it is a real record or a fictional example.
- Changed: the home page now speaks to people who work for several clients, and shows the times of one real launch.

## 0.3.5-preview.12

- Profile-based desktop workspace with linked Chrome profiles and a check of the official Claude extension.
- Account workspace with Skills, resource lists and separately approved tab access.
- Local preview only. It was not published.
