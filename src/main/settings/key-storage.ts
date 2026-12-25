/**
 * Chromium picks the keyring by the desktop's name. On desktops it does not know (MATE, LXQt, Budgie, sway, i3 …) it falls
 * back to plain text, which Planaria refuses, although the same keyring service runs there. Name that service instead.
 * Without one, nothing changes: Planaria still refuses to store a key.
 */
export function keyringSwitch(platform: NodeJS.Platform, desktop: string | undefined, chosen: boolean): string | undefined {
  if (platform !== 'linux' || chosen) return
  const known = /^(?:.*:)?(?:GNOME|Unity|ubuntu|Pantheon|XFCE|X-Cinnamon|Cinnamon|Deepin|COSMIC|UKUI|KDE)(?::.*)?$/i
  return known.test(desktop ?? '') ? undefined : 'gnome-libsecret'
}
