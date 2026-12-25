// The pictures that need accounts: WORLD=guided|accounts|domain|android node accounts.mjs <folder> zh|tw|en
// Real: the Planaria window, the guide, the launch check. Stand-ins (tools/blog-video/worlds.mjs): Google, GitHub,
// Cloudflare, Google Play and Android's build tool. Nothing is bought, uploaded or created anywhere.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { app, home, product, profile, put, save, say, shot, t, w as local, work, world } from './stage.mjs'
let w = local
const find = (d, k = 6) => { for (const f of readdirSync(d, { withFileTypes: true })) if (f.isDirectory()) { if (f.name === 'bootstrap') return join(d, f.name); const x = k && !/node_modules|\.git/.test(f.name) && find(join(d, f.name), k - 1); if (x) return x } }
const stop = (code, seconds = 60) => w.until(`document.querySelector('[data-stop=${code}]') && !document.querySelector('[data-state=running]')`, code, seconds)
const pages = {
  async guided() {
    w = await profile(); await product(); world.agent()
    const at = (id, seconds = 60) => w.until(`document.querySelector('.guided-step[data-step=${id}][aria-busy=false]')`, id, seconds), press = action => w.click(undefined, `dialog.guided [data-action=${action}]`), yours = () => w.until('document.querySelector("[data-helper=yours]")', 'the agent', 40)
    await w.click(undefined, '[data-action=infrastructure]'); await w.click(undefined, '[data-service=gcp] [data-action=guide]')
    await at('signin'); await press('signin'); await w.until('document.querySelector(".guided-waiting")', 'waiting'); await world.person(['click', 'Allow'])
    await at('terms'); await press('lead'); await yours(); await w.until('document.querySelector("[data-helper=yours] blockquote")?.innerText.includes("Agree and continue")', 'the second hint'); await pause(400)
    await shot('lead', 'dialog.guided', w); await world.person(['shot', join(process.argv[2], 'lead-page.png')])
    await world.person(['click', 'I agree to the Google Cloud Platform Terms of Service'], ['click', 'Agree and continue'])
    await at('billing'); await press('lead'); await yours(); await world.person(['click', 'Submit and enable billing']); await at('projects')
    await shot('setup', 'dialog.guided', w)
  },
  async accounts() {
    w = await profile(); world.cloudflare(say.studio)
    const card = (id, rest) => `[data-service=${id}]${rest}`, ready = (id, state) => w.until(`document.querySelector('${card(id, `[data-state=${state}][aria-busy=false]`)}')`, id + ' ' + state, 30)
    await w.click(undefined, '[data-action=infrastructure]')
    await ready('gcp', 'signed-out'); await w.click(undefined, card('gcp', ' [data-action=signin]')); await w.until(`document.querySelector('${card('gcp', '[data-state=choose], [data-service=gcp][data-state=ready]')}')`, 'gcp', 30); if (await w.js('!!document.querySelector("[name=target-gcp]")?.options.length')) await w.choose('[name=target-gcp]', 'mina-products'); await ready('gcp', 'ready')
    await w.click(undefined, card('github', ' [data-action=signin]')); await ready('github', 'choose'); await w.choose('[name=target-github]', 'mina-kite').catch(() => {}); if (!await w.js('document.querySelector("[name=target-github]").value')) await w.choose('[name=target-github]', 'kite-club'); await ready('github', 'ready')
    await w.click(undefined, card('cloudflare', ' [data-action=signin]')); await ready('cloudflare', 'ready')
    await w.click(undefined, card('ga4', ' [data-action=signin]')); await w.until(`document.querySelector('${card('ga4', '[data-state=choose][aria-busy=false]')}')||document.querySelector('${card('ga4', '[data-state=ready]')}')`, 'ga4', 30)
    if (await w.js(`document.querySelector('[data-service=ga4]').dataset.state === 'choose'`)) await w.choose('[name=target-ga4]', await w.js('[...document.querySelector("[name=target-ga4]").options].find(o => o.value).value')); await ready('ga4', 'ready')
    await w.js('document.querySelector(".infra-progress").scrollIntoView({ block: "center" }); document.querySelector("dialog.infrastructure .setup-body, dialog.infrastructure article, dialog.infrastructure > :last-child").scrollTo(0, 0)')
    await shot('accounts', 'dialog.infrastructure', w)
    await w.click(undefined, 'dialog.infrastructure header button.icon'); await product(); put(undefined, find(join(home, 'app-data/profiles')))
    await w.click(t('Release'), '.tree button.subitem'); await w.click(t('Check offline'), 'dialog.release button'); await w.until('document.querySelector(".reading [data-state=green], .reading [data-state=red]")', 'the readings', 60)
    await w.js('[...document.querySelectorAll("dialog.release .reading")][0].scrollIntoView({ block: "start" })'); await shot('check', 'dialog.release', w)
  },
  async domain() {
    await product(); put(); await w.click(t('Launch guide'), 'button.subitem'); await w.see(t('Rehearsal')); await w.click(undefined, '[data-channel=cloudflare]'); await w.choose('select[name=analytics]', 'none'); await w.type('input[name=site]', 'packing-list-demo')
    await w.click(undefined, '[data-action=start]'); await w.until('document.querySelector(".publish-card.good") || document.querySelector("[data-stop]")', 'the end', 90)
    await w.type('input[name=domainKey]', world.key); await w.click(undefined, '[data-action=domain-key]'); await w.until('document.querySelector("input[name=domain]")', 'the search')
    await w.type('input[name=domain]', 'my-packing-list'); await w.click(undefined, '[data-action=domain-search]'); await w.click(undefined, '[data-offer="my-packing-list.app"] button'); await w.until('document.querySelector("[data-quote]")', 'the price')
    await w.click(undefined, 'input[name=renew][value=off]'); await w.click(undefined, 'input[name=agreed]'); await w.js('document.querySelector("[data-quote]").scrollIntoView({ block: "center" })'); await shot('domain', 'dialog.publish')
    // Bought from the stand-in, then two more versions, for the list of versions under the new address.
    await w.click(undefined, '[data-action=domain-buy]'); await w.until('document.querySelector("[data-domain=works]")', 'the domain', 60)
    for (const [n, gap] of [[2, '.01em'], [3, '.02em']]) { put((text, file) => file === 'style.css' ? text + `\nfooter{letter-spacing:${gap}}\n` : text); await w.click(undefined, '[data-action=start]'); await pause(800); await w.until(`document.querySelectorAll('.publish-versions li').length === ${n} && document.querySelector('.publish-card.good')`, 'version ' + n, 90) }
    await w.js('[...document.querySelectorAll(".publish-versions li")].at(-1).scrollIntoView({ block: "end" })'); await shot('update', 'dialog.publish')
  },
  async android() {
    await product(); put(); world.install(); await w.click(t('Launch guide'), 'button.subitem'); await w.see(t('Rehearsal')); await w.click(undefined, '[data-channel=android]')
    await w.click(undefined, '[data-action=start]'); await stop('appid'); await w.click(undefined, '[data-action=continue]'); await stop('play-account', 90); await w.click(undefined, '[data-action=done]'); await stop('play-app')
    const all = join(home, 'app-data/publish/launches'); world.play.uploadByHand(readFileSync(join(all, readdirSync(all)[0], 'store/app-release.aab')), 1)
    await w.click(undefined, '[data-action=done]'); await stop('play-key'); await w.click(undefined, '[data-action=play-key]'); await stop('play-try'); await w.click(undefined, '[data-action=done]'); await stop('play-submit')
    const f = join(work, 'android/app/src/main/res/values/strings.xml'); writeFileSync(f, readFileSync(f, 'utf8').replace('</resources>', '  <string name="share">Share</string>\n</resources>'))
    await w.click(undefined, '[data-action=done]'); await w.until('!document.querySelector("[data-stop=play-submit]")', 'a new run'); await stop('play-try', 90)
    await w.js('[...document.querySelectorAll(".publish-steps li")].at(-1).scrollIntoView({ block: "center" })'); await shot('android', 'dialog.publish')
  }
}
try { await pages[process.env.WORLD]() } catch (error) { console.log(error.message.slice(0, 2500)); await w.shot('failed').catch(() => {}); console.log(app.log().split('\n').filter(l => !/dbus|gvt1/.test(l)).slice(-12).join('\n')); process.exitCode = 1 }
await save(); process.exit()
