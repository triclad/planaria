/** One web address a person or a program may open: HTTPS, or a preview served by this computer. Never with credentials. */
export function sessionUrl(site: unknown): string {
  const url = typeof site === 'string' && /^https?:\/\//i.test(site) && !/[\\\x00-\x1f\x7f]/.test(site) && URL.parse(site)
  if (url && !url.username && !url.password && (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
    return url.href
  }
  throw new Error('Use HTTPS or a loopback HTTP preview URL without embedded credentials.')
}

/** The address a local server prints when it starts. */
export function previewAddress(output: string): string | undefined {
  return /http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{2,5}\b\/?/.exec(output)?.[0]
}
