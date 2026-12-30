import { Button, Dialog } from './ui'
import { useLayoutEffect, useRef, useState } from 'react'
import { accelerator, ariaShortcut, commandIds, commands, keyCaps, pressedCommand, unavailable,
  type CommandId } from '../../main/domain/app-menu'
import { menuMessages } from '../../main/domain/locales/menu'
import { useText } from './i18n'
import { Icon } from './Icon'
import './command-menu.css'

type Action = () => void
export type AppActions = Record<Exclude<CommandId, 'commands' | 'keys'>, Action | undefined>
type Mode = 'all' | 'keys'
const blocked = () => !!document.querySelector('dialog[open]')
const mac = window.planaria.mac
const activeControls = '.tab-strip [data-window=close],.terminal-toolbar [data-window=close]'
function closeFront() {
  const dialog = document.activeElement?.closest<HTMLDialogElement>('dialog[open]') ??
    [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)
  if (dialog) { dialog.requestClose(); return }
  const terminal = document.querySelector('.terminal-panel')
  const end = terminal?.querySelector<HTMLButtonElement>('[data-window=close]')
  const tab = document.querySelector<HTMLButtonElement>('.tab-strip [data-window=close]')
  const target = terminal?.matches(':focus-within,[data-expanded=true]') ? end : tab ?? end
  target?.click()
}

/** Keep native dispatch on the same actions as the sidebar. A dialog owns keyboard
 * focus until it closes, including the toolbar above an unprivileged web view. */
export function useCommandMenu(actions: AppActions) {
  const [mode, setMode] = useState<Mode>()
  const t = useText(menuMessages)
  const handlers = { ...actions, commands: () => setMode('all'), keys: () => setMode('keys') }
  const current = useRef(handlers)
  const sync = useRef(() => {})
  useLayoutEffect(() => { current.current = handlers; sync.current() })
  useLayoutEffect(() => {
    const api = window.planaria.menu
    let sent: string | undefined
    const update = () => {
      const ids = blocked() ? [] : commandIds.filter(id => current.current[id])
      const surface = blocked() || !!document.querySelector(activeControls)
      const key = ids.join(',') + '/' + surface
      if (key !== sent) { sent = key; api.available(ids, surface) }
    }
    sync.current = update
    update()
    const observer = new MutationObserver(changes => {
      if (changes.some(change => change.target instanceof HTMLDialogElement ||
          [...change.removedNodes, ...change.addedNodes].some(n => n instanceof HTMLElement &&
            (n instanceof HTMLDialogElement || n.matches('.window-controls,.terminal-panel') || !!n.querySelector('.window-controls')))))
        update()
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'], childList: true })
    const off = api.subscribe(id => { if (!blocked()) current.current[id]?.() })
    const offClose = api.onClose(closeFront)
    const onKey = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.defaultPrevented) return
      const terminal = event.target instanceof Element && !!event.target.closest('.xterm')
      if (!event.isComposing && !event.altKey && !event.shiftKey && event.code === 'KeyW' &&
          (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey && !terminal) &&
          (blocked() || document.querySelector(activeControls))) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) closeFront()
        return
      }
      if (blocked()) return
      const id = pressedCommand(event, mac, terminal)
      if (!id || !current.current[id]) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) current.current[id]?.()
    }
    window.addEventListener('keydown', onKey, true)
    return () => { off(); offClose(); observer.disconnect(); window.removeEventListener('keydown', onKey, true) }
  }, [])
  const trigger = {
    'data-action': 'command-menu', 'aria-label': t('Application menu'), 'aria-haspopup': 'dialog' as const,
    'aria-keyshortcuts': ariaShortcut(accelerator('commands', mac)!), 'aria-expanded': !!mode,
    title: t('Command menu') + '  ' + keyCaps(accelerator('commands', mac)!).join(' '),
    onClick: handlers.commands
  }
  const panel = mode && <CommandMenu key={mode} initial={mode} actions={handlers} close={() => setMode(undefined)}/>
  return { trigger, panel, shortcuts: handlers.keys }
}

const sections = [
  ['all', 'All commands', 'commands'], ['Accounts', 'Accounts', 'desk'], ['Product', 'Product', 'newProduct'],
  ['Terminal', 'Terminal', 'terminal'], ['View', 'View', 'panel'], ['keys', 'Shortcuts', 'keyboard']
] as const
type Section = typeof sections[number][0]

const order: CommandId[] = ['checks', 'workspace', 'profiles', 'create', 'import', 'terminal', 'preferences', 'updates', 'settings',
  ...commandIds.filter(id => !['checks', 'workspace', 'profiles', 'create', 'import', 'terminal', 'updates',
    'preferences', 'settings', 'commands', 'keys'].includes(id))]

function CommandMenu({ initial, actions, close }: {
  initial: Mode; actions: Record<CommandId, Action | undefined>; close(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [section, choose] = useState<Section>(initial)
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState<CommandId>()
  const t = useText(menuMessages)
  const name = section === 'keys' ? 'Keyboard shortcuts' : 'Command menu'
  const keywords = query.toLowerCase().trim().split(/\s+/)
  const results = (section === 'keys' ? commandIds : order).filter(id => {
    const item = commands[id]
    const group = item.group === 'Planaria' ? 'View' : item.group === 'File' ? id === 'profiles' ? 'Accounts' : 'Product' : item.group
    const shortcut = accelerator(id, mac)
    if (section === 'keys' ? !shortcut : section !== 'all' && section !== group) return false
    const aliases = id === 'preferences' ? 'language theme preferences 语言 語言 主题 主題' :
      id === 'google' ? 'gcloud gcp' : id === 'github' ? 'gh' : id === 'checks' ? 'scan 检测 檢測' :
      id === 'workflow' ? 'claude code duet orchestrate worktree 工作流 編排 编排' :
      id === 'aiBrowser' ? 'chrome claude browser extension login 浏览器 綁定 绑定 扩展 擴充' :
      id === 'enroll' ? 'register signup ollama 注册 註冊 演练 演練' :
      id === 'openings' ? 'register signup aws gitlab vercel posthog appsflyer meta apple google play 开户 開戶' : ''
    const text = [id, item.label, t(item.label), t(group), aliases, shortcut, shortcut && keyCaps(shortcut).join('')].join(' ').toLowerCase()
    return keywords.every(word => text.includes(word))
  })
  const active = focus && results.includes(focus) ? focus : results.find(id => !!actions[id]) ?? results[0]
  const leave = () => { dialog.current?.close(); close() }
  const run = (id?: CommandId) => {
    if (!id || !actions[id]) return
    if (id === 'commands' || id === 'keys') { selectSection(id === 'commands' ? 'all' : 'keys'); return }
    leave()
    actions[id]?.()
  }
  const selectSection = (id: Section) => {
    choose(id); setQuery(''); setFocus(undefined)
    input.current?.focus()
    dialog.current?.querySelector('.command-list')?.scrollTo(0, 0)
  }
  useLayoutEffect(() => {
    input.current?.focus()
  }, [])
  useLayoutEffect(() => {
    if (active) dialog.current?.querySelector('#command-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [active, section, query])
  return <Dialog className="command-menu" ref={dialog} aria-label={t(name)} data-section={section}
    onDismiss={leave}
    onClick={event => { if (event.target === dialog.current) leave() }}>
    <div className="command-shell">
      <div className="command-field">
        <Icon name="search" size={20}/>
        <input ref={input} role="combobox" aria-label={t('Search commands and shortcuts')} autoComplete="off"
          spellCheck={false} aria-autocomplete="list" aria-expanded="true" aria-controls="command-list"
          aria-activedescendant={active && 'command-' + active} placeholder={t('Search commands and shortcuts')} value={query}
          onChange={e => { setQuery(e.target.value); setFocus(undefined) }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) run(active) }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (active) setFocus(results[(results.indexOf(active) + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length])
            }
          }}/>
        {query && <Button variant="icon" aria-label={t('Clear search')} onClick={() => {
          setQuery(''); setFocus(undefined); input.current?.focus()
        }}><Icon name="close"/></Button>}
        <Button className="command-esc" data-action="menu-close" aria-label={t('Close menu')} onClick={leave}>Esc</Button>
      </div>
      <div className="command-body">
        <nav aria-label={t('Menu sections')}>{sections.map(([id, label, icon]) =>
          <Button key={id} data-section={id} aria-pressed={id === section} onClick={() => selectSection(id)}>
            <Icon name={icon} size={17}/><span>{t(label)}</span>
          </Button>)}</nav>
        <div className="command-results">
          <h2>{t(section === 'keys' ? name : sections.find(s => s[0] === section)![1])}<b>{results.length}</b></h2>
          <div id="command-list" className="command-list" role="listbox" aria-label={t(name)}>
            {results.map(id => {
              const entry = commands[id]
              const combo = accelerator(id, mac)
              const disabled = !actions[id]
              return <Button id={'command-' + id} key={id} data-command={id} data-group={entry.group}
                role="option" tabIndex={-1} aria-selected={active === id} aria-disabled={disabled}
                aria-keyshortcuts={combo && ariaShortcut(combo)} onMouseDown={e => e.preventDefault()}
                onMouseMove={() => { if (active !== id) setFocus(id) }} onClick={() => run(id)}>
                <span className="command-glyph"><Icon name={entry.icon} size={17}/></span>
                <span className="command-title">{t(entry.label)}{disabled && <small>{t(unavailable(id))}</small>}</span>
                {combo && <span className="keycaps" aria-hidden="true">{keyCaps(combo).map(k => <kbd key={k}>{k}</kbd>)}</span>}
              </Button>
            })}
          </div>
          {!results.length && <div className="command-empty" role="status"><Icon name="search" size={26}/>{t('No matching commands')}
            <Button onClick={() => selectSection('all')}>{t('Clear search')}</Button></div>}
        </div>
      </div>
      <div className="command-help">
        <span><kbd>↑</kbd><kbd>↓</kbd>{t('Navigate')}</span><span><kbd>↵</kbd>{t('Run')}</span>
        <Button onClick={() => selectSection('keys')}><Icon name="keyboard"/>{t('Keyboard shortcuts')}</Button>
      </div>
    </div>
  </Dialog>
}
