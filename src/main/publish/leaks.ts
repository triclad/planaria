// Only patterns that are never public. Browser keys such as a Firebase web key are meant to be in a page.
const leak = /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}|\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|\b[rs]k_live_[A-Za-z0-9]{16,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}/
export const leaks = (text: string) => leak.test(text)
/** For the details log: credentials and one-time sign-in values never reach it. */
export const redact = (text: string) => text.replace(new RegExp(leak.source, 'g'), '[removed]').replace(/([?&](?:code|state|code_challenge)=)[^&\s]+/g, '$1…')
