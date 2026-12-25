import type { AgentKind } from '../../main/domain/model'
import type { PlanariaApi } from '../../preload'

export type BrowserMode = 'linked' | 'tab' | 'separate'
type TaskApi = {
  profiles: Pick<PlanariaApi['profiles'], 'openLink'>
  tab: Pick<PlanariaApi['tab'], 'start'>
  tasks: PlanariaApi['tasks']
}

export async function launchTask(api: TaskApi, product: string, mode: BrowserMode,
  form: { name: string; agent: AgentKind; prompt: string; url: string }, code?: string) {
  const { name, agent, prompt } = form
  const url = form.url.trim()
  if (mode === 'tab') {
    if (!code) throw new Error('Connect a tab first.')
    return api.tab.start(product, code, name, agent, prompt)
  }
  if (mode === 'separate') {
    if (!url) throw new Error('Choose a URL for the separate agent browser.')
    return api.tasks.startBrowser(product, name || 'browser-task', agent, url, prompt)
  }
  // Keep the URL out of the prompt. Fail before creating a task if the browser binding is stale.
  if (url) await api.profiles.openLink(url)
  return api.tasks.start(product, name || 'task', agent, prompt)
}
