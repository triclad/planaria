type Surface = 'landing' | 'webapp' | 'mobile'

const style = `:root {
  font: 17px/1.5 system-ui, sans-serif;
  color: #172e2d;
  background: #f7f6ee;
  --teal: #16655a;
}
* { box-sizing: border-box; }
body { margin: 0; }
main { margin: auto; max-width: 44rem; padding: clamp(3rem, 12vh, 8rem) 1.25rem; }
header { display: flex; align-items: center; gap: .7rem; font-weight: 650; }
header::before { content: ''; width: 1.5rem; height: 1.5rem; border-radius: 50% 50% 50% 0; background: var(--teal); }
h1 { font-size: clamp(2.4rem, 7vw, 4.5rem); line-height: 1.06; letter-spacing: -.05em; margin-bottom: 1.2rem; }
h1, header, li { overflow-wrap: anywhere; }
button, input, textarea { font: inherit; color: inherit; border-radius: .7rem; padding: .8rem 1rem; }
button { cursor: pointer; color: white; background: var(--teal); border: 0; font-weight: 600; }
button:hover { background: #104b44; }
input, textarea { min-width: 0; border: 1px solid #a9b9af; }
input[type=checkbox] { height: 1.3rem; width: 1.3rem; margin: 0; accent-color: var(--teal); }
form { display: grid; gap: .6rem; }
form:not(.journal) { grid-template-columns: 1fr auto; }
form label { grid-column: 1 / -1; }
ul { padding: 0; list-style: none; }
li { padding: 1rem 0; border-top: 1px solid #d5d9cd; white-space: pre-wrap; }
li label { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: .7rem; }
li:has(:checked) { text-decoration: line-through; opacity: .65; }
p, small { color: #48635c; }
small { display: block; margin-bottom: .5rem; }
#roadmap { margin-top: 2rem; padding: .4rem 1.5rem; border-radius: 1rem; background: #e3ebde; }
.journal { margin-bottom: 2rem; }
textarea { resize: vertical; }
`

const landing = `    <p>Follow the journey from a first prototype to a public launch.</p>
    <button aria-controls="roadmap" aria-expanded="false">See the roadmap</button>
    <section id="roadmap" hidden>
      <h2>What’s ahead</h2>
      <ul>
        <li>Prototype the core workflow</li>
        <li>Invite the first testers</li>
        <li>Open public access</li>
      </ul>
    </section>`

const toggle = `const button = document.querySelector('button')
const panel = document.querySelector('#roadmap')
button.addEventListener('click', () => {
  panel.hidden = !panel.hidden
  button.setAttribute('aria-expanded', String(!panel.hidden))
  button.textContent = panel.hidden ? 'See the roadmap' : 'Hide roadmap'
  track('cta_click')
})
`

function listForm(mobile: boolean) {
  return `    <form${mobile ? ' class="journal"' : ''}>
      <label for="entry">${mobile ? 'What stood out today?' : 'New task'}</label>
      ${mobile ? '<textarea id="entry" rows="4" required maxlength="1200"></textarea>' : '<input id="entry" required maxlength="120">'}
      <button>${mobile ? 'Save entry' : 'Add'}</button>
    </form>
    <p role="status"></p>
    <ul></ul>`
}

function listScript(mobile: boolean) {
  return `const input = document.querySelector('#entry')
const list = document.querySelector('ul')
const status = document.querySelector('[role=status]')
const key = '${mobile ? 'journal' : 'tasks'}:' + document.title
let items = []
try {
  const stored = JSON.parse(localStorage.getItem(key) || '[]')
  if (Array.isArray(stored)) items = stored.filter(item => typeof item?.text === 'string')
} catch {
  status.textContent = 'Saved items could not be loaded.'
}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(items))
    status.textContent = 'Saved in this browser.'
  } catch {
    status.textContent = 'Storage unavailable. Changes are temporary.'
  }
}

function render() {
  list.replaceChildren()
  for (const item of items) {
    const row = document.createElement('li')
    ${mobile ? `const date = document.createElement('small')
    date.textContent = new Date(item.created).toLocaleString()
    row.append(date, item.text)` : `const label = document.createElement('label')
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.checked = item.done
    check.addEventListener('change', () => {
      item.done = check.checked
      save()
    })
    label.append(check, item.text)
    row.append(label)`}
    list.append(row)
  }
}

document.querySelector('form').addEventListener('submit', event => {
  event.preventDefault()
  const text = input.value.trim()
  if (!text) return
  items.unshift({ text, ${mobile ? 'created: Date.now()' : 'done: false'} })
  save()
  render()
  input.value = ''
  input.focus()
  track('${mobile ? 'entry_saved' : 'item_created'}')
})
render()
`
}

function installable(name: string) {
  return {
    'manifest.webmanifest': JSON.stringify({
      name, short_name: Array.from(name).slice(0, 12).join(''), start_url: '/', display: 'standalone',
      theme_color: '#16655a', background_color: '#f7f6ee',
      icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }]
    }, null, 2) + '\n',
    'icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <path fill="#16655a" d="M0 0h512v512H0z"/>
  <path fill="#f7f6ee" d="M128 256a128 128 0 1 1 128 128H128Z"/>
</svg>
`,
    'sw.js': `const cacheName = ${JSON.stringify('journal-v1:' + name)}
const assets = ['/', '/index.html', '/style.css', '/app.js', '/manifest.webmanifest', '/icon.svg']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)))
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !assets.includes(url.pathname)) return
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open(cacheName)
    return await cache.match(url.pathname) || Response.error()
  }))
})
`
  }
}

export function webFiles(surface: Surface, name: string): Record<string, string> {
  const title = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const mobile = surface === 'mobile'
  const marketing = surface === 'landing'
  const heading = marketing ? 'An early look at ' + title : mobile ? 'Daily journal' : 'Task board'
  const script = marketing ? toggle : listScript(mobile)
  return {
    'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <link rel="stylesheet" href="/style.css">
  ${mobile ? '<link rel="manifest" href="/manifest.webmanifest">\n  <meta name="theme-color" content="#16655a">\n  ' : ''}<script type="module" src="/app.js"></script>
</head>
<body>
  <main>
    <header>${title}</header>
    <h1>${heading}</h1>
${marketing ? landing : listForm(mobile)}
  </main>
</body>
</html>
`,
    'style.css': style,
    'app.js': `// Local events only. Attach a consent-aware analytics adapter here.
function track(name) {
  window.dispatchEvent(new CustomEvent('analytics', { detail: { name } }))
}

${script}${mobile ? "\nif ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')\n" : ''}`,
    ...(mobile ? installable(name) : {})
  }
}
