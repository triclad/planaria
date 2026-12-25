import { DialogControls } from './WindowControls'
import { ErrorText } from './ErrorText'
import { useEffect, useRef, useState } from 'react'
import type { Preferences, SkillEntry, ToolInfo } from '../../main/domain/setup'
import type { AgentKind } from '../../main/domain/model'
import { AGENT_LABELS } from '../../main/domain/model'
import type { Parameters } from '../../main/domain/language'
import { toolsMessages } from '../../main/domain/locales/tools'
import { useText } from './i18n'
import { Icon } from './Icon'
import { BridgeSetup } from './BridgeSetup'

const pages = { terminal: 'Terminal', industry: 'Industry', local: 'Local skills', cloud: 'Cloud skills', mcp: 'MCP servers' }
type Page = keyof typeof pages
export type SetupPage = 'terminal' | 'industry' | 'local' | 'mcp'
interface Props {
  initial?: SetupPage
  name: string
  tools: ToolInfo
  agents: Record<AgentKind,boolean>
  update: (value: ToolInfo) => void
  close: () => void
  prompt: (agent: AgentKind, prompt: string) => Promise<void>
}

export function Setup({name,tools,agents,update,close,prompt,initial = 'terminal'}: Props) {
  const t = useText(toolsMessages)
  const modal = useRef<HTMLDialogElement>(null)
  const [page,setPage] = useState<Page>(initial)
  const [prefs,setPrefs] = useState(tools.prefs)
  const [list,setList] = useState<SkillEntry[]>([])
  const [filter,setFilter] = useState('')
  const [repo,setRepo] = useState('openai/skills')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState<{ key: string; params?: Parameters }>()
  const [server,setServer] = useState({name:'',url:''})
  const available = (Object.keys(agents) as AgentKind[]).filter(a => agents[a])
  const [agent,setAgent] = useState(available[0])
  const [customRequest,setRequest] = useState<string>()
  const request = customRequest ?? t('Check this profile’s shell integration. Install any missing Starship, fzf and zoxide plugins and enable completion, history search and syntax highlighting where supported.')
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    setNotice(undefined)
    try { await action() } catch(e) { setError(String(e).replace(/^.*Error: /,'')) }
    finally { setBusy(false) }
  }
  const load = (source: Page) => run(async () => {
    setList([])
    const entries = await window.planaria.setup.skills(source,repo.trim())
    setList(entries)
    if (!entries.length) setNotice({ key: 'No skills found.' })
  })
  useEffect(() => {
    modal.current?.showModal()
    if (initial === 'industry') void load(initial)
  },[initial])
  const save = async (next:Preferences) => {
    const result = await window.planaria.setup.save(next)
    update(result)
    setPrefs(result.prefs)
    setNotice({ key: 'Saved for new sessions in {name}.', params: { name } })
  }
  const navigate = (next:Page) => {
    setList([]); setFilter(''); setPage(next); setError(''); setNotice(undefined)
    if (next === 'industry' || next === 'local') void load(next)
  }
  return <dialog className="setup" ref={modal} onCancel={close} aria-label={t('Profile setup')}>
    <header><strong>{t('Profile setup')} · {name}</strong><DialogControls name="setup"><button data-window="close" className="icon" aria-label={t('Close setup')} onClick={close}><Icon name="close"/></button></DialogControls></header>
    <div className="setup-body">
      <nav>{(Object.keys(pages) as Page[]).map(key => <button key={key} aria-pressed={key === page} disabled={busy}
        onClick={() => navigate(key)}>{t(pages[key])}</button>)}</nav>
      <article>
        <h1>{t(pages[page])}</h1>
        {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
        {notice && <p role="status">{t(notice.key, notice.params)}</p>}
        {page === 'terminal' ? <>
          <div className="pair">
            <label>{t('Default terminal')}<select value={prefs.terminal} onChange={e=>setPrefs({...prefs,terminal:e.target.value as Preferences['terminal']})}>
              {tools.terminals.map(term => <option key={term} value={term}>{term === 'Built-in' ? t(term) : term}</option>)}</select></label>
            <label>{t('Shell')}<select value={prefs.shell} onChange={e=>setPrefs({...prefs,shell:e.target.value as Preferences['shell']})}>
              {tools.shells.map(s=><option key={s}>{s}</option>)}</select></label>
          </div>
          <p>{t('External windows run the profile shell. Manage them in the terminal app. Run planaria-codex or planaria-claude to use this profile’s MCP settings.')}</p>
          {prefs.terminal==='iTerm2' && <p>{t('iTerm2 may ask to open a Planaria .command file. Confirm the file in this profile’s bin directory.')}</p>}
          <label><input type="checkbox" checked={prefs.plugins} onChange={e=>setPrefs({...prefs,plugins:e.target.checked})}/> {t('Enable installed shell plugins')}</label>
          <small>{tools.plugins.join(' · ') || t('No supported plugins detected')}</small>
          <button className="primary" disabled={busy} onClick={()=>run(()=>save(prefs))}>{t('Save terminal settings')}</button>
          <hr/>
          <h2>{t('Set up with an agent')}</h2>
          <p>{t('Keep credentials out of the prompt. Review the installation plan in a new session. Your provider may charge for this request.')}</p>
          <textarea aria-label={t('Setup instructions')} rows={4} value={request} onChange={e=>setRequest(e.target.value)}/>
          <div className="actions">
            <select aria-label={t('Setup agent')} value={agent || available[0] || ''} onChange={e=>setAgent(e.target.value as AgentKind)}>
              {available.map(a=><option key={a} value={a}>{AGENT_LABELS[a]}</option>)}</select>
            <button disabled={!available.length || !request.trim() || busy} onClick={()=>run(async()=>{
              await save(prefs)
              await prompt(agent || available[0], 'First inspect the active profile and propose a plan. Wait for owner approval before installing anything. Use trusted package sources. Limit edits to the current profile home. Never change system settings, access credentials or execute untrusted remote scripts.\n' + request)
              close()
            })}>{t('Start setup')}<Icon name="arrow"/></button>
          </div>
        </> : page === 'mcp' ? <>
          {tools.bridge && <><BridgeSetup name={name} launcher={tools.bridge} on={!!prefs.bridge} busy={busy} change={bridge => void run(() => save({...prefs,bridge}))}/><hr/>
            <h2>{t('Servers this profile uses')}</h2></>}
          <p>{t('Connect trusted HTTPS servers to new Claude Code and Codex sessions. Browser tasks use a separate tool list. Authenticate in your CLI.')}</p>
          {prefs.servers.map((s,i)=><div key={s.name} className="bundle"><span className="label"><b>{s.name}</b><small title={s.url}>{s.url}</small></span>
            <button disabled={busy} onClick={()=>run(()=>save({...prefs,servers:prefs.servers.filter((_,n)=>i!==n)}))}>{t('Disconnect')}</button></div>)}
          <h2>{t('Add a server')}</h2>
          <button className="line" onClick={()=>setServer({name:'openai_docs',url:'https://developers.openai.com/mcp'})}><Icon name="link"/>{t('Use OpenAI Docs endpoint')}</button>
          <input aria-label={t('Server name')} placeholder={t('Server name')} value={server.name} onChange={e=>setServer({...server,name:e.target.value})}/>
          <input type="url" aria-label={t('HTTPS endpoint')} placeholder={t('HTTPS endpoint')} value={server.url} onChange={e=>setServer({...server,url:e.target.value})}/>
          <small>{t('Use a public server URL. Never include tokens, credentials or private links.')}</small>
          <button className="primary" disabled={busy || !server.name || !server.url} onClick={()=>run(async()=>{
            await save({...prefs,servers:[...prefs.servers,server]})
            setServer({name:'',url:''})
          })}>{t('Add to profile')}</button>
        </> : <>
          <p>{t('Install trusted skills into this profile for Codex and Claude Code. Start a new session to load them. Skills may include scripts.')}</p>
          {page === 'industry' && <button className="primary" disabled={busy || !list.some(s => !s.installed)} onClick={()=>run(async()=>{
            for (const item of list.filter(s=>!s.installed)) {
              await window.planaria.setup.install(item.id)
              setList(previous => previous.map(s => s.id===item.id ? {...s,installed:true} : s))
            }
            setNotice({ key: 'All four workflows are installed in {name}', params: { name } })
          })}>{t('Install all four workflows')}</button>}
          {page === 'cloud' && <>
            <div className="actions">{['openai/skills','anthropics/skills'].map(r=><button key={r} onClick={()=>setRepo(r)}>{r}</button>)}</div>
            <div className="actions"><input value={repo} aria-label={t('Public owner/repository')} placeholder={t('Public owner/repository')} onChange={e=>setRepo(e.target.value)}/>
              <button disabled={busy} onClick={()=>load('cloud')}>{t('Browse GitHub')}</button></div>
          </>}
          {list.length>5 && <input type="search" aria-label={t('Filter skills')} placeholder={t('Filter skills')} value={filter} onChange={e=>setFilter(e.target.value)}/>}
          {list.filter(s=>s.name.toLowerCase().includes(filter.toLowerCase())).map(item=><div className="bundle" key={item.id}>
            <span className="label"><b>{item.name}</b><small>{page === 'industry' ? t(item.source) : item.source}</small></span>
            <button disabled={item.installed || busy} onClick={()=>run(async()=>{
              await window.planaria.setup.install(item.id)
              setList(list.map(s=>s.name===item.name?{...s,installed:true}:s))
              setNotice({ key: '{skill} installed in {name}', params: { skill: item.name, name } })
            })}>{t(item.installed ? 'Installed' : 'Install')}</button>
          </div>)}
        </>}
        {busy && <small role="status">{t('Working…')}</small>}
      </article>
    </div>
  </dialog>
}
