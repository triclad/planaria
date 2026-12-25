import type { TabCommand } from '../main/browser/tab-commands'

export interface TabResult { text: string; isError?: boolean; approval?: boolean }

/** Self-contained function injected by Chrome into the isolated world of the granted top frame. */
export function tabAction(origin: string, action: TabCommand, approved: boolean, accessReview = false): TabResult {
  const error = (text: string) => ({ text, isError: true })
  if (location.origin !== origin || location.protocol !== 'https:' || window !== top) return error('Site changed')
  const scope = globalThis as typeof globalThis & {
    planariaControls?: Map<string, { el: HTMLElement; label: string; url?: string }>
  }
  const controls = scope.planariaControls ??= new Map()
  // The site's language may differ from both Planaria and Chrome. Some buttons space out Chinese characters.
  const sensitive = (value: string) =>
    /password|passcode|secret|token|api.?key|credential|verification|sign.?in|log.?in|sign.?up|otp|card|payment|pay\b|billing|checkout|purchase|delete|remove|accept|publish|deploy|submit|send|confirm|upgrade|create|subscribe/i.test(value) ||
    /密码|密碼|口令|密钥|金鑰|私鑰|令牌|權杖|凭据|憑證|验证|驗證|登录|登錄|登入|注册|註冊|信用卡|银行卡|銀行卡|支付|付款|账单|帳單|结账|結帳|购买|購買|删除|刪除|移除|同意|接受|发布|發布|發佈|部署|提交|发送|發送|送出|传送|傳送|确认|確認|升级|升級|创建|建立|订阅|訂閱/.test(value.replace(/\s+/g, ''))
  // Access review is for navigation. Keep obvious changes and switches out even before click approval.
  const changesAccess = (text: string) =>
    /\b(save|apply|grant|allow|authorize|revoke|invite|enable|disable|rotate|reset|disconnect|connect|install|uninstall|add|edit|update|change|toggle)\b/i.test(text.replace(/[_-]/g, ' ')) ||
    /保存|儲存|套用|授予|允许|允許|确认授权|確認授權|撤销|撤銷|吊銷|邀请|邀請|启用|啟用|禁用|停用|重置|重設|断开|中斷|安装|安裝|添加|新增|编辑|編輯|修改|更新|变更|變更|切换|切換/.test(text.replace(/\s+/g, ''))
  const visible = (el: HTMLElement) => {
    const box = el.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    return el.isConnected && box.width > 0 && box.height > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      el.contains(document.elementFromPoint(x, y))
  }
  function describe(el: HTMLElement) {
    if (!visible(el) || el.closest('[aria-hidden="true"],[inert],[contenteditable],:disabled,[aria-disabled="true"]')) return
    const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    const label = (el.getAttribute('aria-label') || (field ? el.labels?.[0]?.innerText || el.placeholder : el.innerText) || '').trim()
    if (!label || label.length > 140) return
    if (sensitive([label, el.id, el.getAttribute('name'), el.getAttribute('autocomplete')].join(' '))) return
    if (!field && el.innerText && el.innerText !== label && sensitive(el.innerText)) return
    if (accessReview && (changesAccess([label, el.innerText, el.id, el.getAttribute('name')].join(' ')) ||
        el.closest('form,[aria-pressed],[aria-checked],[role=switch],[role=checkbox]'))) return
    if (field) {
      if (accessReview || el.readOnly || !['text', 'search', 'textarea'].includes(el.type) ||
          el.form?.querySelector('input[type=password]') || (el.autocomplete && el.autocomplete !== 'off')) return
      return { kind: 'fill', label }
    }
    if (el instanceof HTMLAnchorElement) {
      if (el.origin !== origin || el.hasAttribute('download') || (el.target && el.target !== '_self') ||
          el.hasAttribute('ping') || sensitive(el.pathname) || (accessReview && changesAccess(el.pathname))) return
      return { kind: 'click', label, url: el.href }
    }
    if (el instanceof HTMLButtonElement && (el.type === 'button' || (!el.form && el.type === 'submit' && !el.hasAttribute('type')))) {
      return { kind: 'click', label }
    }
  }
  if (action.name === 'scroll') {
    controls.clear()
    window.scrollBy(0, (action.direction === 'up' ? -1 : 1) * innerHeight * 0.8)
    return { text: 'Scrolled. Request a new snapshot.' }
  }
  if (action.name === 'snapshot') {
    controls.clear()
    const items = []
    for (const el of document.querySelectorAll<HTMLElement>('h1,h2,h3,a[href],button,input,textarea')) {
      if (items.length >= 60) break
      if (el.matches('h1,h2,h3')) {
        if (visible(el) && !el.closest('[contenteditable],[aria-hidden="true"],[inert]') && !sensitive(el.innerText))
          items.push({ heading: el.innerText.slice(0, 140) })
        continue
      }
      const desc = describe(el)
      if (!desc) continue
      const ref = crypto.randomUUID()
      controls.set(ref, { el, label: desc.label, url: desc.url })
      items.push({ ref, label: desc.label, action: desc.kind })
    }
    return { text: JSON.stringify(items) }
  }

  const saved = controls.get(action.ref)
  const desc = saved && describe(saved.el)
  if (!saved || !desc || desc.label !== saved.label || desc.url !== saved.url || desc.kind !== action.name) {
    return error('Control unavailable or changed. Request a new snapshot.')
  }
  if (!approved) return { text: desc.label, approval: true }
  controls.clear()
  if (action.name === 'click') saved.el.click()
  else {
    if (typeof action.text !== 'string' || !action.text || action.text.length > 1000) return error('Invalid text')
    const proto = saved.el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(saved.el, action.text)
    saved.el.dispatchEvent(new Event('input', { bubbles: true }))
    saved.el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  return { text: 'Action dispatched. Check the result with a new snapshot.' }
}
