import { afterEach, expect, it, vi } from 'vitest'
import { tabAction } from '../src/extension/tab'

const origin = 'https://example.invalid'

class Button {
  id = ''
  type = 'button'
  isConnected = true
  click = vi.fn()
  constructor(public innerText: string, public aria?: string) {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 10, height: 10 } }
  checkVisibility() { return true }
  contains() { return true }
  closest(_selector: string): Button | null { return null }
  matches() { return false }
  getAttribute(key: string) { return key === 'aria-label' ? this.aria : null }
}

function snapshot(buttons: Button[], review = false): { label: string; ref: string }[] {
  const frame = {}
  vi.stubGlobal('window', frame)
  vi.stubGlobal('top', frame)
  vi.stubGlobal('location', { origin, protocol: 'https:' })
  vi.stubGlobal('document', { querySelectorAll: () => buttons, elementFromPoint: () => null })
  vi.stubGlobal('planariaControls', new Map())
  vi.stubGlobal('HTMLButtonElement', Button)
  for (const type of ['HTMLInputElement', 'HTMLTextAreaElement', 'HTMLAnchorElement']) vi.stubGlobal(type, class {})
  return JSON.parse(tabAction(origin, { name: 'snapshot' }, false, review).text)
}

afterEach(() => vi.unstubAllGlobals())

it('keeps access review on navigation controls and checks the target again before dispatch', () => {
  const heading = new Button('API key · hidden example')
  heading.matches = () => true
  const toggle = new Button('Access')
  toggle.closest = selector => selector.includes('switch') ? toggle : null
  const details = new Button('Team permissions')
  const items = snapshot([heading, toggle, details, new Button('Save'), new Button('Invite'),
    new Button('Apply changes', 'Settings'), new Button('授予权限'), new Button('儲存'), new Button('撤 銷')], true)
  expect(items.map(item => item.label)).toEqual(['Team permissions'])
  const command = { name: 'click', ref: items[0].ref } as const
  expect(tabAction(origin, command, false, true).approval).toBe(true)
  details.id = 'grant-access'
  expect(tabAction(origin, command, true, true).isError).toBe(true)
  expect(details.click).not.toHaveBeenCalled()
  expect(snapshot([new Button('Invite')])).toHaveLength(1)
})

it('excludes sensitive English and Chinese buttons while keeping safe labels unchanged', () => {
  const blocked = [
    'Delete', '确认', '购买', '确 认', '部署到生产环境', '创建项目', '发送', '升级', '登录', '输入验证码',
    '刪除', '發布', '發佈', '登入', '輸入驗證碼', '購買', '確認', '送出', '建立專案', '註冊', '訂閱'
  ]
  const safe = ['查看详情', '檢視報表', 'Next page']
  const controls = snapshot([
    ...blocked.map(label => new Button(label)), new Button('刪除', 'Action'), new Button('Next', '支付'),
    ...safe.map(label => new Button(label))
  ])
  expect(controls.map(item => item.label)).toEqual(safe)
})

it('rechecks visible text at approval even if the accessible label stays the same', () => {
  const button = new Button('查看详情', 'Details')
  const [item] = snapshot([button])
  const command = { name: 'click', ref: item.ref } as const
  expect(tabAction(origin, command, false)).toEqual({ text: 'Details', approval: true })
  button.innerText = '刪除'
  expect(tabAction(origin, command, true).isError).toBe(true)
  expect(button.click).not.toHaveBeenCalled()
})
