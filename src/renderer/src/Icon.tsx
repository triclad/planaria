// Small original line icons for the desktop controls.
const shapes = {
  flare: 'M2 17h20M5 14a7 7 0 0 1 13.5-2.5h.5a3 3 0 0 1 3 3M12 3V2M3 6l1 1M20 6l-1 1M5 20h14',
  firebase: 'M5 17 8 3l4 8 3-5 4 11-7 4Z M5 17l7-6M7 18l9-9',
  analytics: 'M4 19v-1h2v1zM11 19v-8h2v8zM18 19V4h2v15z',
  github: 'M7 19v-7h2m8 7v-7h-2M5 8V3l4 2h6l4-2v5q2 8-7 8T5 8ZM9 10v1m6-1v1M3 15q1 4 4 4',
  aws: 'M3 15q9 7 18 0m-5-.5 5 .5-2 4M7 11V6l5-2 5 2v5l-5 2ZM7 6l5 2 5-2M12 8v5',
  gitlab: 'm3 13 3-10 3 7h6l3-7 3 10-9 8zM3 13l6-3 3 11 3-11 6 3',
  vercel: 'M12 4 22 20H2ZM8 14h8',
  posthog: 'm3 17 4-1-1-4 4 1V8l4 2 1-5 4 6 3 6H3ZM16 14h.2',
  appsflyer: 'M3 5l18-2-4 17-5-6-5 5v-7ZM7 12 21 3l-9 11',
  metaAds: 'M4 10l12-5v14L4 14zM6 15l2 5h3l-1-4m10-7q3 3 0 6',
  metaDeveloper: 'M3 12q3-12 9 0t9 0q-3-12-9 0t-9 0Z',
  apple: 'M5 18 13 4M10 4l9 14M3 14h11m3 0h4M4 21h16',
  play: 'M5 3v18l16-9ZM5 3l12 11m0-4L5 21',
  gemini: 'M11 4Q10 12 3 13q7 1 8 8 2-7 9-8-7-1-9-9ZM18 3v5m-2.5-2.5h5',
  opencode: 'M5 4h14v16H5ZM9 8h6v5H9ZM9 16h6',
  supabase: 'M13 2 3 14h8v8l10-12h-8Z',
  terraform: 'M3 4l7 3v7l-7-3zM12 8l5 2v6l-5-2ZM12 16l5 2v4l-5-2ZM22 6v6l-3 2V8Z',
  azure: 'M8 4h6l-5 16H3ZM14 4l7 16H9L6 15h11',
  android: 'M4 17v-2a8 8 0 0 1 16 0v2ZM8 8 6 4m10 4 2-4M8.5 13v.3m7-.3v.3M7 20h10',
  flutter: 'M3 12l9-9h7l-9 9 3 3-3 3ZM10 18l6-6h5l-6 6 3 3h-5Z',
  dart: 'M3 6l5-3h9l4 5v11L9 21l-6-7ZM3 6l18 13M8 3l13 5M3 14l6 7',
  java: 'M5 11h12v3q0 4-6 4t-6-4ZM17 12h2a2 2 0 0 1 0 4h-2M4 21h14M11 8q-4-2 2-5m1 5 2-2',
  npm: 'M2 6h20v11H12v3H8v-3H2ZM6 10v4M10 10h4v4h-4ZM18 10v4',
  pnpm: 'M3 3h7v7H3zM14 3h7v7h-7ZM3 14h7v7H3zM14 14h7v7h-7Z',
  python: 'M12 3h4q2 0 2 2v5q0 2-2 2H8q-2 0-2 2v4H4q-2 0-2-3V9q0-2 3-2h7M12 21H8q-2 0-2-2v-4M18 6h2q2 0 2 3v6q0 2-2 2h-8M14 5h.2M10 19h.2',
  xcode: 'M3 4h18v16H3ZM9 8l5-2 2 2-4 2-7 8m6-8 6 7',
  commands: 'M9 9H6a3 3 0 1 1 3-3v12a3 3 0 1 1-3-3h12a3 3 0 1 1-3 3V6a3 3 0 1 1 3 3H9',
  menu: 'M3.5 6h17M3.5 12h17M3.5 18H16',
  profiles: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M17 4.5a4 4 0 0 1 0 7M18 14a5 5 0 0 1 3 5v1',
  newProduct: 'M4 8V6a2 2 0 0 1 2-2h4l2 3h6a2 2 0 0 1 2 2v2M4 8v10a2 2 0 0 0 2 2h6M4 10h12M18 14v8M14 18h8',
  importFolder: 'M3 10h17V9a2 2 0 0 0-2-2h-6L9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6M22 17h-8m3-3-3 3 3 3',
  scan: 'M3 9V6q0-3 3-3h3m6 0h3q3 0 3 3v3m0 6v3q0 3-3 3h-3m-6 0H6q-3 0-3-3v-3M7.5 12l3 3 6-6',
  desk: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 9h18M10 9v11M14 13h3M14 16h2',
  infra: 'M12 2.5 21 7l-9 4.5L3 7zM12 11.5V15M5.5 18v-3h13v3M3 18h5v3H3zM16 18h5v3h-5z',
  connections: 'M4 5h10a2 2 0 0 1 2 2v4M3 7v10a2 2 0 0 0 2 2h6M9 12a2 2 0 1 0 0-4 2 2 0 1 0 0 4M6 16q3-4 6 0M17 17a2.5 2.5 0 1 0-2.5-2.5M17 17h5m-2 0v2',
  mcp: 'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0ZM12 18v3M9 12h6',
  skills: 'M4 4h5l2 2h9v13H4zM4 9h16M8 13h4M8 16h7M16 3v4M14 5h4',
  journey: 'M7 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M7 5h9.5a3.5 3.5 0 0 1 0 7h-9a3.5 3.5 0 0 0 0 7H21M18 16l3 3-3 3',
  compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16.5 7.5l-3 6-6 3 3-6Z',
  resources: 'M4 6.5 12 3l8 3.5-8 3.7ZM4 6.5V17l8 4 8-4V6.5M12 10v11M8 5l8 3.5v4',
  release: 'M15 5h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3M9 3h6v4H9zM8 14l3 3 5-6',
  terminalPlus: 'M4 6l6 6-6 6M14 12h7m-3.5-3.5v7M12 19h8',
  cloud: 'M7 19h10a4.5 4.5 0 1 0 1-8.9 6.6 6.6 0 0 0-12.8-.4A4.8 4.8 0 0 0 7 19ZM5.2 9.7q2-.6 3.8.6',
  claude: 'M12 2v20M2 12h20M5 5l14 14M5 19 19 5M8 3l8 18M3 8l18 8M3 16l18-8M8 21l8-18',
  codex: 'm9 5-7 7 7 7m6-14 7 7-7 7M14 8l-4 8',
  git: 'm10.7 3-8 8a1.7 1.7 0 0 0 0 2.4l8 8a1.8 1.8 0 0 0 2.6 0l8-8a1.8 1.8 0 0 0 0-2.6l-8-8a1.8 1.8 0 0 0-2.6.2ZM8 6l8 8m-5-5v7',
  node: 'M12 2 21 7v10l-9 5-9-5V7ZM8.5 15.5V10L12 8l3.5 2v5.5',
  status: 'M5 6h2m4 0h9M5 12h2m4 0h9M4 18l2 2 3-4M12 18h8',
  keyboard: 'M5 5h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3V8q0-3 3-3ZM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15.5h8',
  updates: 'M4 11a8 8 0 0 1 14-4l2 2 M20 4v5h-5 M20 13a8 8 0 0 1-14 4l-2-2 M4 20v-5h5',
  copy: 'M8 8H20V20H8Z M4 16V4H16',
  check: 'M4 12L10 18L20 6',
  bulb: 'M9 18h6 M10 21h4 M9 15c0-3-4-3-4-7a7 7 0 1 1 14 0c0 4-4 4-4 7H9Z M12 15v-5l2-2 M10 8l2 2',
  chart: 'M4 4V20H21 M9 15V11 M14 15V5 M19 15V8',
  palette: 'M12 3a9 9 0 1 0 0 18c2 0 3-1 2-3s0-3 2-3h2c5 0 4-12-6-12Z M7 12h1 M10 8h1 M15 8h1 M17 11h1',
  setup: 'M3 7H8 M13 7H21 M3 17H13 M18 17H21 M8 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M13 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
  panel: 'M3 4H21V20H3Z M10 4V20',
  right: 'M3 4H21V20H3Z M14 4V20',
  layers: 'M12 3L22 8L12 13L2 8Z M2 12L12 17L22 12 M2 16L12 21L22 16',
  user: 'M16 8A4 4 0 1 1 8 8A4 4 0 0 1 16 8 M4 21V19Q4 15 12 15T20 19V21',
  search: 'M17 10A7 7 0 1 1 3 10A7 7 0 0 1 17 10 M15 15L21 21',
  folder: 'M2 6Q2 4 4 4H9L12 7H20Q22 7 22 9V18Q22 20 20 20H4Q2 20 2 18Z',
  branch: 'M6 3V15 M9 18A3 3 0 1 1 3 18A3 3 0 0 1 9 18 M21 6A3 3 0 1 1 15 6A3 3 0 0 1 21 6 M18 9Q18 18 9 18',
  globe: 'M22 12A10 10 0 1 1 2 12A10 10 0 0 1 22 12 M2 12H22 M12 2C6 7 6 17 12 22C18 17 18 7 12 2',
  terminal: 'M4 5L11 12L4 19 M12 19H21',
  add: 'M5 12H19 M12 5V19',
  arrow: 'M6 12H19 M13 6L19 12L13 18',
  up: 'M12 20V4 M5 11L12 4L19 11',
  minimize: 'M4 12H20',
  maximize: 'M4 9V4H9 M15 4H20V9 M20 15V20H15 M9 20H4V15',
  restore: 'M9 4V9H4 M15 4V9H20 M15 20V15H20 M9 20V15H4',
  collapse: 'M6 9L12 15L18 9',
  external: 'M14 4H20V10 M20 4L10 14 M9 5H4V20H19V15',
  edit: 'M4 16L16 4L20 8L8 20H4Z M13 7L17 11',
  close: 'M6 6L18 18 M18 6L6 18',
  stop: 'M6 6H18V18H6Z',
  code: 'M8 5L2 12L8 19 M16 5L22 12L16 19',
  agent: 'M12 2L14 10L22 12L14 14L12 22L10 14L2 12L10 10Z',
  link: 'M10 14L14 10 M8 11L6 13A4 4 0 0 0 11 19L14 16 M16 13L19 10A4 4 0 0 0 13 4L10 7',
  laptop: 'M4 5H20V17H4Z M2 20H22'
}

export type IconName = keyof typeof shapes
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return <svg data-icon={name} focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={shapes[name]} /></svg>
}

export function ProfileGlyph({ slot, initials }: { slot: number; initials: string }) {
  return <span className="profile-glyph" aria-hidden="true" style={{ background: 'hsl(' + (249 + slot * 137) % 360 + ' 39% 33%)' }}>
    {initials}
  </span>
}

export function Avatar({ name, marker }: { name: string; marker?: { slot: number; initials: string } }) {
  if (marker) return <ProfileGlyph slot={marker.slot} initials={marker.initials}/>
  const hue = Array.from(name).reduce((n, letter) => (n * 31 + letter.charCodeAt(0)) % 360, 0)
  return <span className="avatar" style={{ background: 'hsl(' + hue + ' 38% 34%)' }}>{Array.from(name)[0]?.toUpperCase()}</span>
}
