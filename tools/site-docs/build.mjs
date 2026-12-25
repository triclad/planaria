// Turns docs/learn (tutorials, cases, community) and CHANGELOG.md into static pages under site/docs.
//   node tools/site-docs/build.mjs            writes the pages
//   node tools/site-docs/build.mjs --check    fails when a page is missing or out of date
// The Markdown is the source. It also reads well on GitHub, so edit it there and never the HTML.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '../..')
const learn = join(root, 'docs/learn')
export const languages = { zh: { folder: 'zh-CN', html: 'zh-Hans' }, en: { folder: 'en', html: 'en' } }
export const order = ['first-profile', 'two-clients', 'connect-accounts', 'publish-site', 'authorize-tab', 'fix-problems',
  'case-real-launch', 'case-wrong-account', 'case-two-clients-day', 'community']
const words = {
  zh: { title: '教程与案例', lede: '从建第一个客户档案开始。每篇只讲一件事，照着屏幕上的按钮做。', tutorials: '教程', cases: '案例', more: '社区与更新',
    real: '真实记录', example: '虚构示例', changelog: '更新日志', changelogText: '每个版本改了什么（英文）', home: '首页', download: '下载', other: 'English', otherLang: 'en',
    next: '下一篇', closed: '社区还没有开放。公开仓库上线后，这里会出现链接。', open: '现在可以去：', menu: '目录',
    status: '预览阶段：还没有公开下载。截图使用示例账号，除非图下另有说明。',
    names: { repository: 'GitHub', discussions: 'GitHub Discussions', discord: 'Discord', x: 'X' } },
  en: { title: 'Tutorials and cases', lede: 'Start with your first client profile. Each page covers one task and uses the words on your screen.', tutorials: 'Tutorials', cases: 'Cases', more: 'Community and updates',
    real: 'Real record', example: 'Fictional example', changelog: 'Changelog', changelogText: 'What changed in each version', home: 'Home', download: 'Download', other: '简体中文', otherLang: 'zh',
    next: 'Next', closed: 'The community is not open yet. Links appear here when the repository becomes public.', open: 'Open now:', menu: 'Contents',
    status: 'Preview: there is no public download yet. Pictures use sample accounts unless the caption says otherwise.',
    names: { repository: 'GitHub', discussions: 'GitHub Discussions', discord: 'Discord', x: 'X' } }
}

export const escape = text => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
/** WebP dimensions, so that pictures keep their place while they load. */
export function size(file) {
  const b = readFileSync(file), kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, (n >>> 14 & 0x3fff) + 1] }
  throw Error('Not a WebP picture: ' + file)
}
function address(href, lang) {
  if (/^https:\/\//.test(href)) return href.replace('https://planaria.dev/', '/')
  const page = href.match(/^([a-z-]+)\.md$/)?.[1]
  if (!page || !order.includes(page)) throw Error('Unknown link: ' + href)
  return '/docs/' + lang + '/' + page + '/'
}
/** Bold, code and links. Everything else is escaped. */
export function inline(text, lang) {
  return escape(text).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => '<a href="' + address(href, lang) + '">' + label + '</a>')
}
/** The small part of Markdown that these pages use. Anything unexpected stops the build. */
export function render(source, lang, extra = {}) {
  const say = text => inline(text, lang)
  const cells = row => row.slice(1, -1).split('|').map(cell => cell.trim())
  return source.trim().split(/\n{2,}/).map(block => {
    const lines = block.split('\n')
    if (Object.hasOwn(extra, block)) return extra[block]
    const head = block.match(/^(#{2,3}) (.+)$/)
    if (head) return '<h' + head[1].length + '>' + say(head[2]) + '</h' + head[1].length + '>'
    const picture = block.match(/^!\[([^\]]+)\]\((\S+) "([^"]+)"\)$/)
    if (picture) {
      const path = picture[2].match(/^(?:\.\.\/){3}site(\/docs\/img\/[a-z/-]+\.webp)$/)?.[1]
      if (!path) throw Error('Unknown picture: ' + picture[2])
      const [width, height] = size(join(root, 'site', path))
      return '<figure><img src="' + path + '" width="' + width + '" height="' + height + '" loading="lazy" alt="' + escape(picture[1]) + '"><figcaption>' + say(picture[3]) + '</figcaption></figure>'
    }
    if (lines.every(line => /^\|.*\|$/.test(line))) {
      const names = cells(lines[0])
      return '<table><thead><tr>' + names.map(name => '<th>' + say(name) + '</th>').join('') + '</tr></thead><tbody>' + lines.slice(2).map(line =>
        '<tr>' + cells(line).map((cell, i) => '<td data-h="' + escape(names[i]) + '">' + say(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'
    }
    if (lines.every(line => line.startsWith('> '))) return '<div class="note">' + say(lines.map(line => line.slice(2)).join(' ')) + '</div>'
    const list = lines[0].match(/^(- |\d+\. )/)
    if (list) {
      const items = []
      for (const line of lines) {
        const item = line.match(/^(?:- |\d+\. )(.+)$/)
        if (item) items.push(item[1])
        else if (/^ {2,}\S/.test(line)) items[items.length - 1] += ' ' + line.trim()
        else throw Error('Unexpected line in a list: ' + line)
      }
      const tag = list[1] === '- ' ? 'ul' : 'ol'
      return '<' + tag + '>' + items.map(item => '<li>' + say(item) + '</li>').join('') + '</' + tag + '>'
    }
    if (/^[#!|>]/.test(block)) throw Error('Unsupported Markdown: ' + block.slice(0, 80))
    return '<p>' + say(lines.join(' ')) + '</p>'
  }).join('\n')
}
export function read(lang, slug) {
  const text = readFileSync(join(learn, languages[lang].folder, slug + '.md'), 'utf8')
  const [, head, body] = text.match(/^---\n([\s\S]+?)\n---\n([\s\S]+)$/) ?? []
  const data = Object.fromEntries(head.split('\n').map(line => { const i = line.indexOf(': '); return [line.slice(0, i), line.slice(i + 2).replace(/^"(.*)"$/, '$1')] }))
  if (!data.title || !data.description || !['tutorial', 'real', 'example', 'community'].includes(data.kind)) throw Error('Incomplete heading in ' + slug)
  return { slug, body, ...data }
}

const mark = () => readFileSync(join(root, 'site/index.html'), 'utf8').match(/<symbol id="mk"[\s\S]*?<\/symbol>/)[0]
function shell(lang, slug, title, description, body) {
  const t = words[lang], path = slug ? slug + '/' : '', here = 'https://planaria.dev/docs/'
  return '<!DOCTYPE html>\n<html lang="' + languages[lang].html + '">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<title>' + escape(title) + ' · Planaria</title>\n<meta name="description" content="' + escape(description) + '">\n<meta name="robots" content="noindex">\n' +
    '<link rel="canonical" href="' + here + lang + '/' + path + '">\n<link rel="alternate" hreflang="zh-Hans" href="' + here + 'zh/' + path + '">\n<link rel="alternate" hreflang="en" href="' + here + 'en/' + path + '">\n' +
    '<meta property="og:title" content="' + escape(title) + '">\n<meta property="og:description" content="' + escape(description) + '">\n<meta property="og:image" content="https://planaria.dev/assets/social-preview.png">\n<meta name="twitter:card" content="summary_large_image">\n' +
    '<link rel="icon" href="/assets/planaria-favicon.svg" type="image/svg+xml">\n<link rel="icon" href="/assets/favicon-32.png" sizes="32x32">\n<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">\n' +
    '<link rel="stylesheet" href="/blog/blog.css">\n<link rel="stylesheet" href="/docs/docs.css">\n</head>\n<body>\n<svg width="0" height="0" style="position:absolute" aria-hidden="true">' + mark() + '</svg>\n' +
    '<header class="nav"><div class="wrap"><a class="logo" href="/" aria-label="Planaria · ' + t.home + '"><svg viewBox="0 0 64 64"><use href="#mk"/></svg>Planaria</a><nav class="links"><a href="/docs/' + lang + '/" aria-current="page">' + t.title + '</a></nav>' +
    '<a class="switch" hreflang="' + languages[t.otherLang].html + '" lang="' + languages[t.otherLang].html + '" href="/docs/' + t.otherLang + '/' + path + '">' + t.other + '</a><a class="dl" href="/#download">' + t.download + '</a></div></header>\n' +
    '<main class="wrap">\n' + body + '\n</main>\n<footer><div class="wrap"><span>Planaria</span><a href="/">' + t.home + '</a><a href="/docs/' + lang + '/">' + t.title + '</a><span class="sp">© 2026 NGMOB PTE. LTD.</span></div></footer>\n</body>\n</html>\n'
}
function menu(lang, pages, current) {
  const t = words[lang], item = p => '<li><a href="/docs/' + lang + '/' + p.slug + '/"' + (p.slug === current ? ' class="on" aria-current="page"' : '') + '>' + escape(p.title) + '</a></li>'
  const group = (name, list) => '<b>' + name + '</b><ol>' + list.map(item).join('') + '</ol>'
  return '<nav class="toc" aria-label="' + t.menu + '">' + group(t.tutorials, pages.filter(p => p.kind === 'tutorial')) + group(t.cases, pages.filter(p => ['real', 'example'].includes(p.kind))) +
    group(t.more, [...pages.filter(p => p.kind === 'community'), { slug: 'changelog', title: t.changelog }]) + '</nav>'
}
const badge = (lang, kind) => ['real', 'example'].includes(kind) ? '<span class="badge ' + kind + '">' + words[lang][kind] + '</span>' : ''

/** Every generated file, by its path under site/docs. */
export function pages(links = JSON.parse(readFileSync(join(learn, 'links.json'), 'utf8'))) {
  const out = {}
  for (const lang of Object.keys(languages)) {
    const t = words[lang], list = order.map(slug => read(lang, slug))
    const open = Object.entries(links).filter(([, url]) => url)
    for (const [, url] of open) if (!/^https:\/\/[^\s"<>]+$/.test(url)) throw Error('A community link must be a plain https address.')
    const community = open.length ? '<p>' + t.open + '</p><ul>' + open.map(([name, url]) => '<li><a href="' + url + '">' + t.names[name] + '</a></li>').join('') + '</ul>' : '<div class="note">' + t.closed + '</div>'
    list.forEach((page, i) => {
      const next = list[i + 1]
      out[lang + '/' + page.slug + '/index.html'] = shell(lang, page.slug, page.title, page.description,
        '<div class="layout">' + menu(lang, list, page.slug) + '<article>' + badge(lang, page.kind) + '<h1>' + escape(page.title) + '</h1><p class="lede">' + escape(page.description) + '</p>\n' +
        render(page.body, lang, { '{{links}}': community }) + (next ? '\n<a class="next" href="/docs/' + lang + '/' + next.slug + '/"><small>' + t.next + '</small>' + escape(next.title) + '</a>' : '') + '</article></div>')
    })
    const cards = kinds => '<div class="cards">' + list.filter(p => kinds.includes(p.kind)).map(p => '<a class="tile" href="/docs/' + lang + '/' + p.slug + '/">' + badge(lang, p.kind) + '<h3>' + escape(p.title) + '</h3><p>' + escape(p.description) + '</p></a>').join('') +
      (kinds.includes('community') ? '<a class="tile" href="/docs/' + lang + '/changelog/"><h3>' + t.changelog + '</h3><p>' + t.changelogText + '</p></a>' : '') + '</div>'
    out[lang + '/index.html'] = shell(lang, '', t.title, t.lede, '<div class="head"><h1>' + t.title + '</h1><p class="lede">' + t.lede + '</p><p class="by">' + t.status + '</p></div>\n<section class="group"><h2>' + t.tutorials + '</h2>' + cards(['tutorial']) +
      '</section>\n<section class="group"><h2>' + t.cases + '</h2>' + cards(['real', 'example']) + '</section>\n<section class="group"><h2>' + t.more + '</h2>' + cards(['community']) + '</section>')
    const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').replace(/^# .+\n/, '')
    out[lang + '/changelog/index.html'] = shell(lang, 'changelog', t.changelog, t.changelogText, '<div class="layout">' + menu(lang, list, 'changelog') + '<article lang="en"><h1>' + t.changelog + '</h1>\n' + render(log, lang) + '</article></div>')
  }
  // The visitor's language decides. Without scripts, both links are there to choose from.
  out['index.html'] = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Planaria · Tutorials and cases</title>\n<meta name="robots" content="noindex">\n<link rel="stylesheet" href="/blog/blog.css">\n<script>\nlet l;try{l=localStorage.getItem("pl-lang2")}catch(e){}\nlocation.replace("/docs/"+((l||navigator.language).match(/^(zh|tw)/i)?"zh":"en")+"/")\n</script>\n</head>\n<body><main class="wrap"><div class="head"><p><a href="/docs/en/">Tutorials and cases</a></p><p lang="zh-Hans"><a href="/docs/zh/">教程与案例</a></p></div></main></body>\n</html>\n'
  return out
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = pages(), site = join(root, 'site/docs')
  if (process.argv.includes('--check')) {
    const stale = Object.entries(files).filter(([path, text]) => !existsSync(join(site, path)) || readFileSync(join(site, path), 'utf8') !== text).map(([path]) => path)
    if (stale.length) { console.error('Run node tools/site-docs/build.mjs. Out of date:\n' + stale.join('\n')); process.exit(1) }
  } else {
    for (const lang of Object.keys(languages)) if (existsSync(join(site, lang))) for (const name of readdirSync(join(site, lang))) rmSync(join(site, lang, name), { recursive: true })
    for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(site, path)), { recursive: true }); writeFileSync(join(site, path), text) }
  }
  console.log(Object.keys(files).length + ' pages')
}
