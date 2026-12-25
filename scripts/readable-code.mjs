// Can the packed code be read like the source? It compares the two: names that the source declares, comments that it holds,
// and lines indented like written code. check-contents.mjs asks this for every package.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const declared = /(?:^|[;{}\s])(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]{8,})(?=\s*(?:[=(<{:]|extends\b))/g

// These hold files that Planaria writes into a person's product. Their notes are for that person and stay as they are.
const productFiles = /(?:^|[\\/])(?:domain[\\/]analytics|products[\\/]templates(?:[\\/].*)?|publish[\\/]android-template)\.ts$/

/** The longer names and the comments of the source, which no packed file should show. */
export function sourceTraces(folder) {
  const names = new Set(), comments = new Set()
  for (const file of readdirSync(folder, { recursive: true }).map(String).filter(name => /\.tsx?$/.test(name) && !productFiles.test(name))) {
    const text = readFileSync(join(folder, file), 'utf8')
    for (const row of text.matchAll(declared)) names.add(row[1])
    for (const row of text.matchAll(/^[ \t]*(?:\/\/|\/?\*\*?)[ \t]*(.{30,}?)[ \t]*(?:\*\/)?$/gm)) comments.add(row[1])
  }
  return { names, comments }
}

/** What gives a packed file away. `files` are pairs of name and text. Empty when nothing does. */
export function readable({ names, comments }, files) {
  return files.flatMap(([file, text]) => {
    const kept = [...new Set([...text.matchAll(declared)].map(row => row[1]).filter(name => names.has(name)))]
    const said = [...comments].filter(comment => text.includes(comment))
    // Starters and pages that Planaria writes for a product are texts inside the code and keep their lines, so a few may look like this.
    const lines = text.match(/^(?: {2,}|\t+)(?:const|let|return|if|await|this\.)\b.*$/gm)?.length ?? 0
    return [
      ...(kept.length ? [file + ': ' + kept.length + ' names of the source, such as ' + kept.slice(0, 5).join(', ')] : []),
      ...(said.length ? [file + ': ' + said.length + ' comments of the source, such as “' + said[0].slice(0, 60) + '”'] : []),
      ...(lines * 400 > text.length ? [file + ': ' + lines + ' lines indented like written code'] : []),
      ...(/\/\/[#@] ?sourceMappingURL=/.test(text) ? [file + ': a link to a source map'] : [])
    ]
  })
}
