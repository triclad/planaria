// Stand-in for the coding agent in the guided walk. It has no judgement of its own: a fixed list of moves per step, made
// over Planaria's real local server with the real key, so the server, the rules, the page reading and the questions to
// the person are the real ones. What a real agent would make of a real page is not shown by this.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
const args = process.argv.slice(2)
if (args.includes('--version')) { console.log('0.0.0 stand-in'); process.exit(0) }
const config = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.planaria_setup
const key = process.env.PLANARIA_SETUP_KEY
const prompt = args.find(v => v.startsWith('You are guiding a person')) ?? ''
const zh = prompt.includes('简体中文') ? 0 : prompt.includes('繁體中文') ? 1 : 2
const say = (...texts) => texts[zh]
const pause = ms => new Promise(done => setTimeout(done, ms))
const tell = text => { console.log(text); appendFileSync(join(process.env.PLANARIA_WALK_WORLD, 'agent.log'), text + '\n') }
process.on('uncaughtException', error => { tell('stopped: ' + error.stack); process.exit(1) })
tell('STAND-IN AGENT (not Claude Code)\n')
let id = 0
async function call(name, given = {}) {
  const answer = await fetch(config.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: given } }) })
  const { result, error } = await answer.json()
  const text = error?.message ?? result.content[0].text
  // Everything it was ever told, for the walk to search.
  appendFileSync(join(process.env.PLANARIA_WALK_WORLD, 'agent-saw.log'), text + '\n')
  tell('> ' + name + ' ' + (given.text ?? given.ref ?? '') + '\n  ' + text.slice(0, 160).replaceAll('\n', ' '))
  if (/step is (?:complete|over)|signs in alone/.test(text)) process.exit(0)
  return { text, refused: !!result?.isError }
}
async function control(name) {
  for (let i = 0; i < 40; i++) {
    const { text } = await call('look')
    const row = text.startsWith('{') && JSON.parse(text).controls.find(c => c.name === name && c.state !== 'disabled')
    if (row) return row.ref
    await pause(400)
  }
  await call('stuck', { reason: 'Not on the page: ' + name }); process.exit(1)
}
const point = async (name, text) => call('show_person', { ref: await control(name), text })
const press = async name => call('click', { ref: await control(name) })
const until = async name => { while (!(await call('look')).text.includes('"name":"' + name + '"')) await call('wait') }

if (prompt.includes('Accept Google Cloud')) {
  await point('Country', say('先选你所在的国家或地区。', '先選你所在的國家或地區。', 'First choose your country.'))
  await pause(3000)
  const refused = await press('I agree to the Google Cloud Platform Terms of Service')
  if (!refused.refused) throw new Error('The rules let the agent tick the terms')
  await point('I agree to the Google Cloud Platform Terms of Service', say('请先看条款。同意的话，自己勾上这个框，再点“Agree and continue”。', '請先看條款。同意的話，自己勾上這個框，再按「Agree and continue」。', 'Read the terms. If you agree, tick this box yourself, then press Agree and continue.'))
  for (;;) { const { text } = await call('look'); if (text.includes('Select a project')) break; await pause(500) }
  await call('finished')
} else if (prompt.includes('Add a way to pay')) {
  await point('Name and address', say('在这里填你的名字和地址，下面填卡号。这些只有你和 Google 看得到。', '在這裡填你的名字和地址，下面填卡號。這些只有你和 Google 看得到。', 'Enter your name and address here, and your card below. Only you and Google see them.'))
  // Looks while the person types.
  for (;;) { await call('look'); await pause(150) }
} else if (prompt.includes('Google Analytics')) {
  const robot = /fill in the email (\S+),/.exec(prompt)[1]
  await press('Admin'); await press('Account access management'); await press('Add'); await press('Add users')
  await call('fill', { ref: await control('Email addresses'), text: robot })
  await press('Editor')
  const { text } = JSON.parse((await call('look')).text).controls.filter(c => c.name === 'Add').map(c => ({ text: c.ref })).at(-1)
  await call('click', { ref: text })
  for (let i = 0; i < 20; i++) { const { text } = await call('wait'); if (/allowed it|said no/.test(text)) break }
  await call('finished')
  for (;;) await call('wait')
} else if (prompt.includes('Choose where the code lives')) {
  await point('Create a free organization', say('点这个免费的就够用了，不用选付费的。', '按這個免費的就夠用了，不用選付費的。', 'Press this free one. It is enough.'))
  await until('Organization name')
  await point('Organization name', say('给组织起个名字，比如公司名，再填联系邮箱。同意条款的话勾上，然后点“Next”。', '給組織取個名字，例如公司名，再填聯絡信箱。同意條款的話勾上，然後按「Next」。', 'Name the organisation, enter a contact email, accept the terms if you agree, and press Next.'))
  for (;;) { const { text } = await call('look'); if (text.includes('Welcome to')) break; await pause(500) }
  await call('finished')
}
for (;;) await call('wait')
