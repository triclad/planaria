export function testKeychain(home: string, options?: { platform?: NodeJS.Platform; run?: (file: string, args: string[], options: { env: Record<string, string> }) => string }): string | undefined
