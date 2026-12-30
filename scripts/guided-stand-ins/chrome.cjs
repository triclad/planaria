// Stand-in for Google Chrome in the guided walk: the same Chromium engine, inside Electron. Planaria starts and closes it
// with the same arguments and finds the same port file, lock file and page tree as in Chrome. Every https address is
// answered here with a simulated page that says so; nothing leaves this computer. The "hand" is the person: it presses
// what the walk tells it to, through the window and not through the debugging port.
const { app, BrowserWindow, protocol } = require('electron')
const fs = require('fs'), path = require('path')
const world = process.env.PLANARIA_WALK_WORLD
const at = name => path.join(world, name)
const read = name => { try { return JSON.parse(fs.readFileSync(at(name), 'utf8')) } catch { return undefined } }
const write = (name, value) => { fs.writeFileSync(at(name) + '.new', JSON.stringify(value)); fs.renameSync(at(name) + '.new', at(name)) }
const has = name => fs.existsSync(at(name))
const mark = name => fs.writeFileSync(at(name), '')
const cloud = change => { const state = read('cloud.json'); change(state); write('cloud.json', state) }
const address = process.argv.at(-1).startsWith('https://') ? process.argv.at(-1) : 'about:blank'

const page = (title, body, script = '') => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>
body{font:16px/1.55 system-ui,sans-serif;margin:0;color:#222;background:#f4f4f2}#sim{background:#ffe9a8;padding:8px 24px;font-weight:600}
main{max-width:620px;margin:28px auto;background:#fff;border:1px solid #ddd;border-radius:12px;padding:22px 30px}label{display:block;margin:14px 0}
input:not([type=checkbox]):not([type=radio]),select{display:block;font:inherit;padding:8px;width:100%;box-sizing:border-box}button,a.b{font:inherit;padding:9px 18px;margin:8px 8px 0 0;cursor:pointer}
</style><div id="sim">SIMULATED PAGE · not the real ${title.split(' · ')[0]}</div><main>${body}</main><script>
const at=q=>document.querySelector(q), post=(p,b={})=>fetch(p,{method:'POST',body:JSON.stringify(b)}).then(r=>r.text());${script}</script></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } })
const away = to => new Response(null, { status: 302, headers: { location: to } })

async function answer(request) {
  const url = new URL(request.url)
  const post = request.method === 'POST'
  const body = post ? await request.json() : {}
  if (url.hostname === 'accounts.google.com') {
    if (post) {
      // The real page may refuse a browser that says it is automated. This one always does.
      fs.appendFileSync(at('sign-ins.log'), url.pathname + ' webdriver=' + body.webdriver + '\n')
      if (body.webdriver) return new Response('refused')
      mark('google-session')
      // Moved into place whole: the tool polls for this file and must never read it while it is still empty.
      if (url.searchParams.get('tool')) { const file = at('allow-' + url.searchParams.get('tool')); fs.writeFileSync(file + '.part', read('cloud.json').account); fs.renameSync(file + '.part', file) }
      return new Response(url.searchParams.get('next') ?? '')
    }
    return page('Google sign-in', '<h1>Sign in with Google</h1><p id="who">' + read('cloud.json').account + '</p><p>' + (url.searchParams.get('tool') ? 'Google Cloud SDK wants to access your Google Account.' : 'Sign in to go on.') + '</p><button id="allow">Allow</button><p id="said"></p>',
      `at('#allow').onclick=async()=>{const r=await post(location.href,{webdriver:navigator.webdriver});if(r==='refused')at('#said').textContent='This browser or app may not be secure.';else if(r)location.href=r;else at('main').innerHTML='<h1>You are now signed in</h1><p>You can close this page.</p>'}`)
  }
  if (/^(?:console\.cloud|analytics)\.google\.com$/.test(url.hostname) && !has('google-session')) return away('https://accounts.google.com/v3/signin/identifier?next=' + encodeURIComponent(url.href))
  if (url.hostname === 'console.cloud.google.com') {
    if (url.pathname === '/terms') { cloud(state => { state.terms = true }); return new Response('ok') }
    if (url.pathname === '/billing/done') { cloud(state => { state.billing = { id: '01ABCD-234567-89EF01', name: 'My way to pay' } }); return new Response('ok') }
    if (url.pathname.startsWith('/billing')) return page('Google Cloud · Billing', `<h1>Create a billing account</h1><p>You are charged only for what you use.</p><label>Country<select><option>Singapore</option><option>Taiwan</option></select></label>
<label>Name and address<input autocomplete="off"></label><label>Card number<input autocomplete="off"></label><button id="go">Submit and enable billing</button>`,
      `at('#go').onclick=async()=>{await post('/billing/done');at('main').innerHTML='<h1>Billing is on</h1>'}`)
    return page('Google Cloud', read('cloud.json').terms ? '<h1>Welcome</h1><p>Select a project.</p>' : `<h1>Welcome</h1><label>Country<select id="country"><option>Singapore</option><option>Taiwan</option></select></label>
<label><input type="checkbox" id="ok"> I agree to the Google Cloud Platform Terms of Service</label><button id="go" disabled>Agree and continue</button>`,
      `if(at('#go')){at('#ok').onchange=e=>at('#go').disabled=!e.target.checked;at('#go').onclick=async()=>{await post('/terms');location.reload()}}`)
  }
  if (url.hostname === 'analytics.google.com') {
    if (post) { write('analytics.json', body); return new Response('ok') }
    if (url.searchParams.get('view') === 'access') return page('Google Analytics · Account access', `<h1>Account access management</h1><p id="list">1 user</p><button id="plus" aria-label="Add" aria-haspopup="menu" aria-expanded="false">+</button><div id="menu" hidden role="menu"><button role="menuitem">Add users</button></div>
<form id="form" hidden><label>Email addresses<input id="mail" type="text" autocomplete="off"></label><label><input type="radio" name="role">Viewer</label><label><input type="radio" name="role" id="editor">Editor</label><button type="button" id="save">Add</button></form>`,
      `at('#plus').onclick=()=>{at('#menu').hidden=false;at('#plus').setAttribute('aria-expanded','true')};at('#menu button').onclick=()=>{at('#menu').hidden=true;at('#form').hidden=false};
at('#save').onclick=async()=>{await post(location.href,{email:at('#mail').value,editor:at('#editor').checked});at('#form').hidden=true;at('#list').textContent='2 users: '+at('#mail').value}`)
    return page('Google Analytics', url.searchParams.get('view') === 'admin' ? '<h1>Admin</h1><button onclick="location.search=\'?view=access\'">Account access management</button>' : '<h1>Home</h1><p>Welcome back.</p><button onclick="location.search=\'?view=admin\'">Admin</button>')
  }
  if (url.hostname === 'github.com') {
    if (url.pathname === '/login/device') {
      if (post) { mark('github-session'); fs.writeFileSync(at('allow-gh'), read('cloud.json').login); return new Response('ok') }
      return page('GitHub · Device', '<h1>Device activation</h1><label>Code<input id="code" autocomplete="off"></label><button id="go">Authorize github</button>',
        `at('#go').onclick=async()=>{if(at('#code').value!=='KITE-2468')return;await post(location.href);at('main').innerHTML='<h1>Congratulations, you are all set</h1>'}`)
    }
    if (url.pathname === '/account/organizations/new') {
      if (post) { write('orgs.json', [body.name]); return new Response('ok') }
      return page('GitHub · New organization', '<h1>Set up your organization</h1><label>Organization name<input id="name" autocomplete="off"></label><label>Contact email<input id="mail" autocomplete="off"></label><label><input type="checkbox" id="ok">I hereby accept the Terms of Service</label><button id="go">Next</button>',
        `at('#go').onclick=async()=>{if(!at('#ok').checked)return;await post(location.href,{name:at('#name').value});at('main').innerHTML='<h1>Welcome to '+at('#name').value+'</h1>'}`)
    }
    if (url.pathname === '/organizations/plan') return page('GitHub · Plans', '<h1>Pick a plan for your organization</h1><p>Free · Team · Enterprise</p><a class="b" href="/account/organizations/new">Create a free organization</a><button>Continue with Team</button>')
    return page('GitHub', '<h1>Sign up</h1>')
  }
  return page(url.hostname, '<h1>Not part of this walk</h1>')
}

const windows = []
function show(url) {
  // Nobody at this computer should take a simulated page for a real one, or press something in it by accident.
  const quiet = process.platform === 'darwin' && !process.env.PLANARIA_WALK_SHOW
  const window = new BrowserWindow({ width: 1000, height: 760, autoHideMenuBar: true, ...(quiet ? { show: false, focusable: false, skipTaskbar: true, opacity: 0 } : {}) })
  if (quiet) { window.setIgnoreMouseEvents(true); window.showInactive() }
  windows.push(window)
  window.on('closed', () => windows.splice(windows.indexOf(window), 1))
  void window.loadURL(url).catch(() => {})
}
const pause = ms => new Promise(done => setTimeout(done, ms))
/** Runs in the page: find what carries this name, as a person reads it. */
const find = `name=>[...document.querySelectorAll('button,a,input,select')].find(el=>el.getClientRects().length&&(el.innerText?.trim()===name||el.getAttribute('aria-label')===name||[...(el.labels??[])].some(l=>l.innerText.trim().startsWith(name))))`
/** Chromium now and then drops a click on a busy computer. A person would see that and press again; one that arrived is never repeated. */
async function press(contents, [x, y]) {
  await contents.executeJavaScript('window.__pressed=false;window.addEventListener("click",()=>{window.__pressed=true},{capture:true,once:true});0')
  for (let attempt = 0; attempt < 5; attempt++) {
    for (const type of ['mouseDown', 'mouseUp']) contents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
    for (let i = 0; i < 20; i++) {
      await pause(100)
      // A page that is gone took the click with it.
      if (contents.isDestroyed() || await contents.executeJavaScript('window.__pressed!==false').catch(() => true)) return
    }
  }
  throw new Error('The click did not arrive')
}
async function hand() {
  let last = 0
  for (;;) {
    await pause(80)
    if (has('stop')) return app.exit()
    const job = read('hand.json')
    if (!job || job.id === last || !windows.length) continue
    last = job.id
    const contents = windows.at(-1).webContents
    // A window that has just opened shows nothing for a moment. Chromium drops clicks until then, and nobody can press what is not there.
    const seen = async () => {
      let picture
      for (let i = 0; i < 40 && !picture?.length; i++) { await pause(250); if (!contents.isLoading()) picture = await contents.capturePage().then(image => image.toPNG(), () => undefined) }
      return picture
    }
    let said = 'ok'
    try {
      for (const [act, name, value] of job.acts) {
        if (act === 'shot') { fs.writeFileSync(name, await seen()); continue }
        if (act === 'text') { said = await contents.executeJavaScript('location.href+"\\n"+document.body.innerText'); continue }
        await seen()
        let point
        for (let i = 0; i < 100 && !point; i++) {
          point = await contents.executeJavaScript(`(()=>{const el=(${find})(${JSON.stringify(name)});if(!el||el.disabled)return;el.scrollIntoView({block:'center'});if(${act === 'type'}){el.focus();el.select?.()}const r=el.getBoundingClientRect();return [r.x+Math.min(r.width/2,60),r.y+r.height/2]})()`).catch(() => undefined)
          if (!point) await pause(100)
        }
        if (!point) throw new Error('Not on the page: ' + name)
        if (act === 'type') await contents.insertText(value)
        else await press(contents, point)
        await pause(350)
      }
    } catch (error) { said = 'FAILED ' + error.message }
    write('hand-' + job.id + '.json', said)
  }
}
if (process.platform === 'darwin' && !process.env.PLANARIA_WALK_SHOW) app.setActivationPolicy('accessory')
// Like Chrome: a second start with the same folder hands its page over to the first one and ends.
if (!app.requestSingleInstanceLock({ address })) app.quit()
else {
  app.on('second-instance', (_e, _argv, _dir, data) => show(data.address))
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(() => { protocol.handle('https', request => answer(request).catch(error => new Response(String(error), { status: 500 }))); show(address); void hand() })
}
