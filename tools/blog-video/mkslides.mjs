// mkslides.mjs <lesson>: writes slides/<lesson>.html from the lesson's own slides, with the shared look and player of slides.html
import { readFileSync, writeFileSync } from 'node:fs'
const id = process.argv[2], L = (await import(`./${id}.mjs`)).default, base = readFileSync('slides.html', 'utf8')
const css = `.step{background:#fff;border:3px solid #DCDEEA;border-radius:22px;height:130px;display:grid;place-items:center;text-align:center;font-size:38px;font-weight:700;padding:0 14px}.arrow{font-size:40px;color:#4338CA;font-weight:700;width:40px;text-align:center;line-height:50px}.tag.r{background:#B4232F}ol li b{font-weight:700}`
const head = base.slice(0, base.indexOf('</style>')) + css + base.slice(base.indexOf('</style>'), base.indexOf('<section'))
writeFileSync(`slides/${id}.html`, L.slides ? head + L.slides.map(s => `<section class="g" data-b="${s.b.join('-')}">${s.html}</section>`).join('\n') + base.slice(base.indexOf('<script>')) : base)
