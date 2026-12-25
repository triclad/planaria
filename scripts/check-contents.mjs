// electron-builder runs this on every package before it signs it: the app holds what runs and nothing else of the repository,
// its code cannot be read like the source,
// and Launchkit is there with the licences it needs.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { extractFile, listPackage } from '@electron/asar'
import { readable, sourceTraces } from './readable-code.mjs'

const wanted = new Set(['node_modules', 'out', 'package.json', 'resources'])

/** The top-level names in the app that do not belong there. */
export function strangers(files) {
  return [...new Set(files.map(file => file.split(/[\\/]/).filter(Boolean)[0]))].filter(name => name && !wanted.has(name)).sort()
}

export default function checkContents({ appOutDir, electronPlatformName, packager }) {
  const resources = electronPlatformName === 'darwin'
    ? join(appOutDir, packager.appInfo.productFilename + '.app', 'Contents', 'Resources') : join(appOutDir, 'resources')
  const asar = join(resources, 'app.asar')
  const files = listPackage(asar, { isPack: false })
  const extra = strangers(files)
  if (extra.length) throw new Error('The package would carry files that are not part of the app: ' + extra.join(', '))
  const maps = files.filter(file => /^[\\/]?out[\\/].*\.map$/.test(file))
  if (maps.length) throw new Error('The package would carry source maps: ' + maps.join(', '))
  const code = files.map(file => file.replace(/^[\\/]/, '')).filter(file => /^out[\\/].*\.js$/.test(file)).map(file => [file, extractFile(asar, file).toString('utf8')])
  const extension = join(resources, 'extension')
  for (const file of readdirSync(extension).filter(name => name.endsWith('.js'))) code.push(['extension/' + file, readFileSync(join(extension, file), 'utf8')])
  const found = readable(sourceTraces('src'), code)
  if (found.length) throw new Error('The code in the package can be read like the source:\n' + found.join('\n'))
  if (!files.some(file => /licences\.txt$/.test(file))) throw new Error('The licences of the code inside the window are missing.')
  for (const name of [electronPlatformName === 'win32' ? 'launch.exe' : 'launch', 'licenses', '_internal']) {
    if (!existsSync(join(resources, 'launchkit', name))) throw new Error('Launchkit is not packed yet: run pnpm build:launchkit first.')
  }
}
