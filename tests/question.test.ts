import { expect, it } from 'vitest'
import { layout } from '../src/main/domain/question'
import { answers, questionPage } from '../src/main/question-page'

const ask = { title: 'Read the GA4 dashboard · Workshop', cancel: 'Cancel', accept: 'Approve once', place: 'Workshop' }

it('turns labels into rows and keeps sentences, addresses and lists as text', () => {
  const { title, blocks } = layout({ ...ask, detail: ['Product · Paper kite', 'Service account · reader@example.invalid', '服务账号：reader@example.invalid', 'https://kite.example/a', 'Kite · Bluesky · @kite', 'Read only. Uses quota.', 'Note: this cannot be undone.'].join('\n') })
  expect(title).toBe('Read the GA4 dashboard')
  expect(blocks).toEqual([
    { kind: 'facts', rows: [['Product', 'Paper kite'], ['Service account', 'reader@example.invalid'], ['服务账号', 'reader@example.invalid']] },
    { kind: 'text', text: 'https://kite.example/a' }, { kind: 'text', text: 'Kite · Bluesky · @kite' }, { kind: 'text', text: 'Read only. Uses quota.' }, { kind: 'text', text: 'Note: this cannot be undone.' }])
})

it('never reshapes what follows an empty line, and shows a query as code', () => {
  const post = 'Price · 20\n  Name: kite\n\nSee you there'
  expect(layout({ ...ask, detail: 'Paper kite\n\n' + post }).blocks.at(-1)).toEqual({ kind: 'text', text: post })
  expect(layout({ ...ask, detail: 'Paper kite\n\nSELECT a: b\nFROM t' }).blocks.at(-1)).toEqual({ kind: 'code', text: 'SELECT a: b\nFROM t' })
  expect(layout({ ...ask, title: 'Delete it?', detail: undefined })).toEqual({ title: 'Delete it?', blocks: [] })
})

it('loses no word of a question', () => {
  const detail = 'A · 1\nplain\nB: 2\n\nC · 3'
  const text = JSON.stringify(layout({ ...ask, detail }).blocks)
  for (const word of ['A', '1', 'plain', 'B', '2', 'C · 3']) expect(text).toContain(word)
})

it('holds no script, escapes every value, and puts the refusal first', () => {
  const page = questionPage({ ...ask, title: '<img src=x onerror=alert(1)>', detail: 'Name · "><script>1</script>\n\n</p><form action=x>' }, 'dark', 'en')
  expect(page).not.toMatch(/<script|<img|<form action/)
  expect(page).toContain("default-src 'none'")
  expect(page.indexOf(answers.cancel)).toBeLessThan(page.indexOf(answers.accept))
  expect(page).toMatch(/cancel" autofocus/)
  // The colors come from the app's own style sheet, for every theme.
  for (const theme of ['midnight', 'forest', 'light']) expect(page).toContain('data-theme="' + theme + '"')
})

it('shares the dialog material and applies only validated numeric transparency to the scriptless page', () => {
  const page = questionPage(ask, 'forest', 'zh-CN', { cards: 50, dialogs: 20 })
  expect(page).toContain('--dialog-transparency:20%')
  expect(page).toContain('class="surface-dialog"')
  expect(page).toContain('prefers-reduced-transparency')
  expect(page).toContain('class="primary"')
  expect(page).toContain('<form><div class="button-pair">')
  expect(page).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))')
  const unsafe = questionPage(ask, 'light', 'en', { cards: 0, dialogs: '0"><script>' as unknown as number })
  expect(unsafe).not.toContain('<script>')
  expect(unsafe).toContain('--dialog-transparency:10%')
})
