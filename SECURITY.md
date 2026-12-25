# Security

**Do not report a vulnerability in a public issue.** Use **Security → Report a vulnerability** in this repository.
Include the version, your system and the steps. Leave out real credentials, cookies and account names.

Only the newest preview receives fixes.

## What to expect from a profile

- A profile separates configuration folders, sign-ins and the linked Chrome profile to prevent mix-ups.
- It is not a security boundary. All profiles run as the same system user and can reach that user's files.
- On macOS each profile saves CLI sign-ins in its own keychain. If a system dialog offers to reset your
  keychain, choose **Cancel** and report it here.
- Planaria does not read the private storage of the Claude extension or your Chrome cookies.
