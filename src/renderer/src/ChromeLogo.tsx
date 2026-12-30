import { useId } from 'react'

/** Google Chrome's own logo, used only where the linked Google Chrome is meant. See NOTICE.md. */
export function ChromeLogo({ size = 16 }: { size?: number }) {
  const id = 'chrome' + useId().replace(/\W/g, '')
  const fill = (name: string) => 'url(#' + id + name + ')'
  return <svg data-logo="chrome" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id + 'r'} x1="3.2173" y1="15" x2="44.7812" y2="15" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#d93025"/><stop offset="1" stopColor="#ea4335"/></linearGradient>
      <linearGradient id={id + 'y'} x1="20.7219" y1="47.6791" x2="41.5039" y2="11.6837" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#fcc934"/><stop offset="1" stopColor="#fbbc04"/></linearGradient>
      <linearGradient id={id + 'g'} x1="26.5981" y1="46.5015" x2="5.8161" y2="10.506" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#1e8e3e"/><stop offset="1" stopColor="#34a853"/></linearGradient>
    </defs>
    <circle cx="24" cy="24" r="12" fill="#fff"/>
    <path fill={fill('r')} d="M24 12H44.7812a23.9939 23.9939 0 0 0-41.5639.0029L13.6079 30l.0093-.0024A11.9852 11.9852 0 0 1 24 12Z"/>
    <path fill={fill('y')} d="M34.3913 30.0029 24.0007 48A23.994 23.994 0 0 0 44.78 12.0031H23.9989l-.0025.0093A11.985 11.985 0 0 1 34.3913 30.0029Z"/>
    <path fill={fill('g')} d="M13.6086 30.0031 3.218 12.006A23.994 23.994 0 0 0 24.0025 48L34.3931 30.0029l-.0067-.0068a11.9852 11.9852 0 0 1-20.7778.007Z"/>
    <circle cx="24" cy="24" r="9.5" fill="#1a73e8"/>
  </svg>
}
