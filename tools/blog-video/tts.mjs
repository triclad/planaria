// tts.mjs [lesson…]: prints the narration that has no recording yet, in batches of up to `max` characters. The marker is a
// pause the narrator keeps, so the clips can be cut apart. A line that was spoken before is found by its words in audio.json.
import { existsSync, readFileSync } from 'node:fs'
const max = 520, all = ['tour','google','github','direction','create','develop','rehearse','hosting','domain','update','data','check','android','iterate','intro']
const audio = JSON.parse(readFileSync(import.meta.dirname + '/audio.json', 'utf8'))
let cur = [], len = 0, k = 0, name = ''
const out = () => { if (cur.length) console.log(JSON.stringify({ key: `${name}.${k++}`, beats: cur.map(b => b[0]), text: cur.map(b => b[1]).join('<#1.6#>') })); cur = []; len = 0 }
for (const id of process.argv.length > 2 ? process.argv.slice(2) : all) {
  const L = (await import(`./${id}.mjs`)).default
  if (name && !/^(hosting|data|intro)$/.test(id)) { out(); k = 0 }
  if (!/^(hosting|data|intro)$/.test(id) || !name) name = id
  L.beats.forEach((b, n) => { const t = b.tts ?? b.say; if (audio[`${id}-${n}`]?.say === t) return
    if (len + t.length > max) out(); cur.push([`${id}-${n}`, t]); len += t.length })
}
out()
