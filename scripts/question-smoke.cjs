// The confirmation panel in a real window: its shape in every theme, and that only the owner's own key or click answers it.
// Run: node_modules/.bin/electron scripts/question-smoke.cjs [folder for pictures]
const { app, BrowserWindow, nativeTheme } = require('electron')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const assert = require('node:assert')
const { tmpdir } = require('node:os')
const root = resolve(__dirname, '..'), out = mkdtempSync(join(tmpdir(), 'planaria-question-')), shots = process.argv[2] && resolve(process.argv[2])
app.setPath('userData', join(out, 'data'))
if (process.platform === 'darwin') app.setActivationPolicy('accessory')
const pause = ms => new Promise(done => setTimeout(done, ms))
const samples = {
  facts: { place: 'studio', cancel: '取消', accept: '仅批准本次', title: '读取 GA4 看板 · studio', detail: ['产品 · 纸风筝', '媒体资源 · 123456789', 'Google 用户 · owner@example.invalid',
    '服务账号 · planaria-reader@fictional-workshop-519003-s2.iam.gserviceaccount.com', '配额项目 · fictional-workshop-519003-s2', '最近 7 个完整自然日，对比之前 7 天', '每天的访客, 访客从哪里来, 看得最多的页面, 事件, 设备, 国家或地区', '只读。会使用 Data API 配额。 数据只留在这个窗口。'].join('\n') },
  long: { place: 'studio', cancel: 'Cancel', accept: 'Post now', title: 'Post to 2 accounts now?', detail: 'Paper Kite\nBluesky · @paperkite.example\nX · @paperkite\nIt is public at once.\n\n' + Array.from({ length: 30 }, (_, i) => 'Line ' + (i + 1) + ' of the post · it stays as it is <b>&').join('\n') },
  short: { cancel: 'Keep it', accept: 'Remove from the list', title: 'Remove Paper Kite from Planaria?', detail: 'Its folder, code and versions stay on this computer.\n\n/Users/owner/paper-kite' }
}
app.whenReady().then(async () => {
  const { build } = await import('vite')
  await build({ configFile: false, root, logLevel: 'error', build: { ssr: join(root, 'src/main/question.ts'), outDir: out, emptyOutDir: false, rollupOptions: { external: ['electron'], output: { format: 'cjs', entryFileNames: 'question.cjs' } } } })
  const { questionPanel } = require(join(out, 'question.cjs'))
  const win = new BrowserWindow({ show: false, width: 1280, height: 820, webPreferences: { backgroundThrottling: false } })
  // Pictures need a window that is on the screen. This one is there without being seen, clicked or focused.
  win.setOpacity(0); win.setIgnoreMouseEvents(true); win.showInactive()
  await win.loadURL('data:text/html,<body style="background:%23171717;color:white;font:40px system-ui">The app behind it</body>')
  const top = () => win.contentView.children.at(-1).webContents
  const open = async (sample, theme) => {
    const before = win.contentView.children.length, answer = questionPanel(win, samples[sample], { theme, language: 'zh-CN' })
    for (let i = 0; win.contentView.children.length === before; i++) { assert(i < 100, 'no panel'); await pause(50) }
    await pause(500)
    return { answer, page: top() }
  }
  const key = async (page, keyCode) => { for (const type of ['keyDown', ...(keyCode === 'Enter' ? ['char'] : []), 'keyUp']) page.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : keyCode }); await pause(150) }
  if (shots) mkdirSync(shots, { recursive: true })
  // Measure a detached copy. The real approval view must continue to reject all script.
  const mirror = new BrowserWindow({ show: false, width: 800, height: 700 })
  for (const [sample, theme] of [['facts', 'dark'], ['facts', 'light'], ['facts', 'midnight'], ['long', 'forest'], ['short', 'dark']]) {
    nativeTheme.themeSource = theme === 'light' ? 'light' : 'dark'
    const { answer, page } = await open(sample, theme)
    await mirror.loadURL(page.getURL())
    for (const width of [800, 400, 320]) {
      mirror.setContentSize(width, 700)
      const sizes = await mirror.webContents.executeJavaScript(`[...document.querySelectorAll('.button-pair button')].map(button => {
        const { width, height } = button.getBoundingClientRect()
        return [width, height, button.scrollWidth <= button.clientWidth + 1]
      })`)
      assert.equal(sizes.length, 2)
      assert.deepStrictEqual(sizes[0], sizes[1])
      assert(sizes[0][0] > 0 && sizes[0][1] >= 36 && sizes[0][2])
    }
    if (shots) {
      const picture = await win.webContents.capturePage().then(() => page.capturePage())
      writeFileSync(join(shots, sample + '-' + theme + '.png'), picture.toPNG())
    }
    await key(page, 'Escape')
    assert.equal(await answer, false, 'Escape means no')
  }
  mirror.destroy()
  let { answer, page } = await open('facts', 'dark')
  await key(page, 'Enter')
  assert.equal(await answer, false, 'Enter alone means no, because Cancel has the focus')
  ;({ answer, page } = await open('facts', 'dark'))
  await key(page, 'Tab'); await key(page, 'Enter')
  assert.equal(await answer, true, 'the second button means yes')
  ;({ answer, page } = await open('facts', 'dark'))
  await assert.rejects(Promise.race([page.executeJavaScript('1'), pause(1500).then(() => { throw new Error('no script') })]))
  win.destroy()
  assert.equal(await answer, false, 'closing the window means no')
  console.log('PASS question panel')
}).then(() => 0, error => { console.error(error); return 1 }).then(code => { rmSync(out, { recursive: true, force: true }); app.exit(code) })
app.on('window-all-closed', () => {})
