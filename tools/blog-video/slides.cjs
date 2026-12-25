// electron slides.cjs <lesson> <part> <parts>: draws the explainer frames that change, as frames/<lesson>/<number>.jpg at 30 a second
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path')
const at = process.argv.findIndex(a => a.endsWith('slides.cjs')), id = process.argv[at + 1], part = +process.argv[at + 2], parts = +process.argv[at + 3], one = process.argv[at + 4]
const T = JSON.parse(fs.readFileSync(path.join(__dirname, 'slides', id + '.json'))), out = path.join(__dirname, one ? 'peek' : 'frames/' + id); fs.mkdirSync(out, { recursive: true })
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1920, height: 1080, useContentSize: true, frame: false, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } })
  w.webContents.setFrameRate(60); w.webContents.on('console-message', e => console.log(e.message))
  await w.loadFile(path.join(__dirname, 'slides', id + '.html')); const js = c => w.webContents.executeJavaScript(c)
  await js(`setup(${JSON.stringify(T.times)},${JSON.stringify(T.cues)});document.fonts.ready.then(()=>1)`)
  let want = []
  if (one) want = one.split(',').map(Number).map(t => Math.round(t * 30))
  else { const all = []; for (const [a, b] of T.slides) for (let f = Math.ceil(a * 30); f < b * 30; f++) all.push(f)
    const flags = await js(`${JSON.stringify(all)}.map(f=>busy(f/30))`); const keep = all.filter((f, i) => flags[i] || (i && flags[i - 1]) || f % 90 === 0); const n = Math.ceil(keep.length / parts); want = keep.slice(part * n, (part + 1) * n) }
  await js('render(0)'); await w.webContents.capturePage(); await new Promise(r => setTimeout(r, 300)); await w.webContents.capturePage()
  for (const f of want) {
    await js(`render(${f / 30});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`)
    const im = await w.webContents.capturePage(); fs.writeFileSync(path.join(out, (one ? id + '-' : '') + String(f).padStart(6, '0') + '.jpg'), im.toJPEG(95))
  }
  console.log('part', part, want.length); app.exit(0)
})
