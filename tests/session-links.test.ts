import { Terminal, type ILink } from '@xterm/xterm'
import { describe, expect, it, vi } from 'vitest'
import { launchTask, taskBlocker } from '../src/renderer/src/task-routing'
import { linkActivation, terminalLinks } from '../src/renderer/src/terminal-links'

function api() {
  return {
    profiles: { openLink: vi.fn() },
    tasks: { start: vi.fn(), startBrowser: vi.fn() },
    tab: { start: vi.fn() }
  }
}

const form = { agent: 'codex' as const, name: '', prompt: 'Show the preview', url: 'http://127.0.0.1:3456/' }

describe('new task browser routing', () => {
  it('opens the link first in the owning window without adding the URL to the prompt', async () => {
    const client = api()
    await launchTask(client, 'demo', 'linked', form)
    expect(client.profiles.openLink).toHaveBeenCalledWith(form.url)
    expect(client.profiles.openLink).toHaveBeenCalledBefore(client.tasks.start)
    expect(client.tasks.start).toHaveBeenCalledWith('demo', 'task', 'codex', form.prompt)
    expect(client.tasks.startBrowser).not.toHaveBeenCalled()
    expect(client.tab.start).not.toHaveBeenCalled()
  })

  it('never retries on another browser when the linked profile cannot be verified', async () => {
    const client = api()
    client.profiles.openLink.mockRejectedValue(new Error('Profile unavailable'))
    await expect(launchTask(client, 'demo', 'linked', form)).rejects.toThrow('unavailable')
    expect(client.tasks.start).not.toHaveBeenCalled()
    expect(client.tasks.startBrowser).not.toHaveBeenCalled()
    expect(client.tab.start).not.toHaveBeenCalled()
    await launchTask(client, 'demo', 'linked', { ...form, url: ' ' })
    expect(client.tasks.start).toHaveBeenCalledOnce()
    expect(client.profiles.openLink).toHaveBeenCalledOnce()
  })

  it('keeps dedicated browser and shared tab actions explicit and separate', async () => {
    const client = api()
    await expect(launchTask(client, 'demo', 'tab', form)).rejects.toThrow('Connect')
    await expect(launchTask(client, 'demo', 'separate', { ...form, url: '' })).rejects.toThrow('URL')
    await launchTask(client, 'demo', 'tab', form, 'sample')
    expect(client.tab.start).toHaveBeenCalledWith('demo', 'sample', '', 'codex', form.prompt)
    await launchTask(client, 'demo', 'separate', form)
    expect(client.tasks.startBrowser).toHaveBeenCalledWith('demo', 'browser-task', 'codex', form.url, form.prompt)
    expect(client.profiles.openLink).not.toHaveBeenCalled()
    expect(client.tasks.start).not.toHaveBeenCalled()
  })
})

describe('the button that starts a task', () => {
  const ready = { mode: 'linked' as const, url: '', busy: false, browserAgent: true, installed: true, accountSaved: true }

  it('is ready with an installed assistant and names the reason when it is not', () => {
    expect(taskBlocker(ready)).toBe('')
    expect(taskBlocker({ ...ready, browserAgent: false })).toBe('')
    expect(taskBlocker({ ...ready, busy: true })).toBe('Starting…')
    expect(taskBlocker({ ...ready, installed: false })).toContain('not available')
    expect(taskBlocker({ ...ready, mode: 'tab' })).toContain('Connect the Chrome tab')
    expect(taskBlocker({ ...ready, mode: 'separate' })).toContain('address')
    expect(taskBlocker({ ...ready, mode: 'separate', url: 'https://kite.example', accountSaved: false })).toContain('account')
    expect(taskBlocker({ ...ready, mode: 'separate', url: 'https://kite.example' })).toBe('')
    expect(taskBlocker({ ...ready, mode: 'separate', url: 'https://kite.example', browserAgent: false })).toContain('Claude Code or Codex')
  })
})

describe('embedded terminal links', () => {
  const click = (options: Partial<MouseEvent>) => ({ button: 0, ...options }) as MouseEvent

  it('maps wrapped URLs to the right cells after wide characters and requires a modified click', async () => {
    const open = vi.fn()
    const term = new Terminal({ cols: 16 })
    const provider = terminalLinks(term, linkActivation(open))
    try {
      await new Promise<void>(resolve => term.write('预览 ' + form.url + '\r\nfile:///tmp', resolve))
      const links = (row: number) => new Promise<ILink[] | undefined>(resolve => provider.provideLinks(row, resolve))
      const [link] = (await links(2))!
      expect(link.text).toBe(form.url)
      expect(link.range).toEqual({ start: { x: 6, y: 1 }, end: { x: 5 + form.url.length - 16, y: 2 } })
      expect((await links(1))![0].text).toBe(form.url)
      expect(await links(3)).toEqual([])
      link.activate(click({}), link.text)
      link.activate(click({ metaKey: true, button: 2 }), link.text)
      expect(open).not.toHaveBeenCalled()
      link.activate(click({ metaKey: true }), link.text)
      link.activate(click({ ctrlKey: true }), link.text)
      expect(open).toHaveBeenCalledTimes(2)
      expect(open).toHaveBeenCalledWith(form.url)
    } finally {
      term.dispose()
    }
  })

  it('reveals only the real origin of a hidden OSC 8 destination and respects cancellation', () => {
    const consent = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    const open = vi.fn()
    const activate = linkActivation(open, consent)
    const event = click({ metaKey: true })
    const url = 'https://site.example.invalid/start?state=demo'
    activate(event, 'javascript:void(0)')
    activate(event, 'file:///tmp')
    expect(consent).not.toHaveBeenCalled()
    activate(event, url)
    expect(consent).toHaveBeenCalledWith('https://site.example.invalid')
    expect(open).not.toHaveBeenCalled()
    activate(event, url)
    expect(open).toHaveBeenCalledWith(url)
  })
})
