// The website's screenshots, taken in the real Planaria window:
//   PLANARIA_APP=<app checkout, installed and built> node tools/site-shots/shots.mjs <folder> zh|tw|en [new home folder]
// Real: every window, click, Git commit, test run, rehearsal and version. Stand-ins, named on the website next to the
// picture: the market numbers (Planaria's own SAMPLE rows), the code (written before, in example/) and Cloudflare.
import { setTimeout as pause } from 'node:timers/promises'
import { app, electron, put, save, say, shot, t, w } from './stage.mjs'

const top = (selector, block = 'start') => w.js(`[...document.querySelectorAll(${JSON.stringify(selector)})].at(-1).scrollIntoView({ block: '${block}' })`).then(() => pause(300))
const done = () => w.until('document.querySelector(".publish-card.good") || document.querySelector("[data-stop]")', 'the end', 90)
const dialog = 'dialog[open]'
try {
  await w.click(t('Directions'))
  await w.type('.direction-form input', say.direction); await w.type('.direction-form textarea', say.brief); await w.click(t('Save direction'))
  const title = `input[aria-label="${t('Candidate title')}"]`
  await w.type(title, say.first); await w.type(`input[placeholder="${t('First version in one line')}"]`, say.note); await w.click(t('Add candidate')); await w.see(say.first)
  await w.click(t('Add sample data')); await pause(500)
  await w.type(title, say.second); await w.click(t('Add candidate')); await pause(500); await w.click(t('Add sample data')); await pause(500)
  await w.click(t('Build the report')); await w.until('document.querySelector(".direction-report")', 'the report')
  // The first candidate at the top, a little air above it.
  await w.js(`(() => { let card = document.querySelector('.direction-score'); while (card && !card.innerText.includes(${JSON.stringify(t('Choose this candidate'))})) card = card.parentElement
    card.scrollIntoView({ block: 'start' }); let box = card.parentElement; while (box.scrollHeight <= box.clientHeight + 4) box = box.parentElement; box.scrollBy(0, -14) })()`)
  await shot('direction', dialog)
  await w.js(`(() => { const b = [...document.querySelectorAll('button')].filter(b => b.innerText.trim() === ${JSON.stringify(t('Choose this candidate'))}); b[0].click() })()`)
  await w.click(t('Open the idea')); await w.click(t('New product from idea'))
  await w.type('input[name=slug]', 'packing-list'); await w.click(undefined, 'dialog.new-product button[type=submit]'); await w.see(t('Run tests'))
  await shot('product', 'main')

  await w.click(t('Run tests')); await w.until('/pass 2/.test(document.querySelector(".xterm-rows")?.innerText)', 'two tests', 30)
  put()
  await w.click(t('Starter')); await w.click(t('Run tests')); await w.until('/pass 6/.test([...document.querySelectorAll(".xterm-rows")].map(x => x.innerText).join(" "))', 'six tests', 30)
  await shot('tests', 'main')
  await w.click(t('New task')); await w.type(`main input[placeholder="${t('Task name')}"]`, say.task); await w.type('main textarea', say.prompt)
  await shot('develop', 'main')

  await w.click(t('Launch guide'), 'button.subitem'); await w.see(t('Rehearsal'))
  const quiet = await w.js(`[...document.querySelector('select[name=analytics]').options].find(o => o.text === ${JSON.stringify(t('Do not count visits'))}).value`)
  await w.choose('select[name=analytics]', quiet)
  put((text, file) => file === 'test.mjs' ? text + "\ntest('broken', () => { throw new Error('broken on purpose') })\n" : text)
  await w.click(undefined, '[data-action=start]'); await w.until('document.querySelector("[data-stop=tests]")', 'the stop', 60)
  await shot('rehearse', dialog)
  put(); await w.click(undefined, '[data-action=continue]'); await done(); await shot('rehearsed', dialog)

  await w.click(undefined, '[data-channel=cloudflare]'); await w.type('input[name=site]', 'packing-list-demo')
  await w.click(undefined, '[data-action=start]'); await done(); await shot('launch', dialog)
  await w.click(undefined, '[data-channel=rehearsal]'); await w.choose('select[name=analytics]', 'ga4'); await w.type('input[name=measurementId]', 'G-EXAMPLE12')
  await w.click(undefined, '[data-action=start]'); await pause(800); await done(); await w.js(`document.querySelector('dialog.publish article').scrollTo(0, 0)`); await shot('counting', dialog)
  const url = /http:\/\/127\.0\.0\.1:\d+/.exec(await w.js('document.querySelector("dialog.publish article").innerText'))[0]
  await electron(`const b = new e.BrowserWindow({ width: 760, height: 560, useContentSize: true }); b.setMenuBarVisibility(false); globalThis.__site = b; await b.loadURL(${JSON.stringify(url)})`)
  const site = await app.attach(row => row.url.startsWith(url)); site.count = 90
  await site.js(`document.querySelector('#plan button').click()`); await pause(500); await site.js(`scrollTo(0, 0); document.documentElement.style.scrollbarWidth = 'none'`)
  await shot('data', 'body', site)
  await electron('globalThis.__site.destroy()')
  await w.click(undefined, 'dialog.publish header button'); await w.click(t('Product journey'), 'button.subitem'); await pause(800); await shot('journey', dialog)
} catch (error) { console.log(error.message.slice(0, 2500)); await w.shot('failed').catch(() => {}); process.exitCode = 1 }
await save(); process.exit()
