import { Button, Dialog } from './ui'
import { useEffect, useRef, useState } from 'react'
import { productNavMessages } from '../../main/domain/locales/product-nav'
import type { Product } from '../../main/domain/model'
import { lookOf, partNote, productColors, productIcons, type ProductPart, type ProductStatus } from '../../main/domain/product-nav'
import type { OnlineProduct } from '../../main/domain/publish'
import { DialogControls } from './WindowControls'
import { Icon } from './Icon'
import { useText } from './i18n'
import './product-nav.css'

const parts: { id: ProductPart; title: string; icon: string; named?: true; first?: true }[] = [
  { id: 'analysis', title: 'Product analysis', icon: 'compass' },
  { id: 'tasks', title: 'Tasks', icon: 'board', named: true },
  { id: 'work', title: 'Development', icon: 'code' },
  { id: 'version', title: 'Versions', icon: 'up' },
  { id: 'resources', title: 'Base resources', icon: 'resources', named: true },
  { id: 'creatives', title: 'Creatives', icon: 'palette', named: true, first: true },
  { id: 'social', title: 'Social accounts', icon: 'chat', named: true },
  { id: 'ads', title: 'Ads', icon: 'metaAds', named: true, first: true },
  { id: 'numbers', title: 'Performance', icon: 'chart', named: true, first: true }
]

/** The state of every product that is unfolded. `moment` changes when something it rests on may have changed. */
export function useStatuses(ids: string[], moment: string) {
  const [rows, setRows] = useState<Record<string, ProductStatus>>({})
  const wanted = ids.join(' ')
  useEffect(() => {
    let live = true
    const read = () => { for (const id of wanted.split(' ').filter(Boolean))
      void window.planaria.products.status(id).then(row => { if (live) setRows(all => ({ ...all, [id]: row })) }, () => { if (live) setRows(all => ({ ...all, [id]: { product: id } })) }) }
    const wait = setTimeout(read, 60)
    const off = window.planaria.publish.subscribe(read), offGrowth = window.planaria.growth.subscribe(read), offNumbers = window.planaria.release.subscribe(read)
    window.addEventListener('focus', read)
    return () => { live = false; clearTimeout(wait); off(); offGrowth(); offNumbers(); window.removeEventListener('focus', read) }
  }, [wanted, moment])
  return rows
}

interface Props {
  products: Product[]; selected: string | null; named: boolean; ready: boolean; busy: boolean; moment: string
  match(name: string): boolean; online(id?: string): OnlineProduct | undefined
  home(id: string): void; go(id: string, part: ProductPart): void; changed(): void; remove(id: string): void
  create(): void; add(): void; directions(): void; ideas(): void; journeys(): void
}
/** Products only. Ways to add one are behind the plus, so a product never looks like a command. */
export function ProductNav({ products, selected, named, ready, busy, moment, match, online, home, go, changed, remove, create, add, directions, ideas, journeys }: Props) {
  const t = useText(productNavMessages), menu = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState<Product>()
  const isOpen = (p: Product) => p.open ?? p.id === selected
  const status = useStatuses(products.filter(isOpen).map(p => p.id), moment)
  const pick = (then: () => void) => () => { menu.current?.hidePopover(); then() }
  return <div className="group nav-products">
    <div className="section">{t('Products')}<Button variant="icon" title={t('Add a product')} aria-label={t('Add a product')} disabled={busy || !ready} popoverTarget="add-product"><Icon name="add"/></Button></div>
    <div id="add-product" className="add-product" popover="auto" ref={menu}>
      <Button data-action="new-product" onClick={pick(create)}><Icon name="newProduct"/>{t('New product')}</Button>
      <Button data-action="add-existing" onClick={pick(add)}><Icon name="importFolder"/>{t('Add an existing folder')}</Button>
      <hr/>
      <Button data-action="directions" onClick={pick(directions)}><Icon name="compass"/>{t('Find a direction')}</Button>
      <Button data-action="ideas" onClick={pick(ideas)}><Icon name="bulb"/>{t('Product ideas')}</Button>
      <Button data-action="journeys" onClick={pick(journeys)}><Icon name="journey"/>{t('All journeys')}</Button>
    </div>
    {!products.length && <div className="no-products"><Button disabled={busy || !ready} onClick={create}><Icon name="newProduct"/>{t('New product')}</Button>
      <Button variant="ghost" disabled={busy} onClick={add}><Icon name="importFolder"/>{t('Add an existing folder')}</Button></div>}
    {products.filter(p => match(p.name) || p.id === selected).map(p => {
      const look = lookOf(p), open = isOpen(p), live = online(p.id)
      const toggle = () => void window.planaria.products.fold(p.id, !open).then(changed)
      return <div key={p.id} className="product" data-product-row={p.id} data-open={open}>
        <div className={p.id === selected ? 'product-row active' : 'product-row'} onContextMenu={async e => {
          e.preventDefault()
          if (busy) return
          const row = e.currentTarget
          const action = await window.planaria.menu.product(open)
          if (!row.isConnected || document.querySelector('dialog[open]')) return
          if (action === 'open') home(p.id)
          if (action === 'toggle') toggle()
          if (action === 'edit') setEditing(p)
          if (action === 'remove') remove(p.id)
        }}>
          <Button variant="icon" className="fold" aria-expanded={open} aria-label={t(open ? 'Collapse {name}' : 'Expand {name}', { name: p.name })}
            onClick={toggle}><Icon name="collapse" size={13}/></Button>
          <Button className="item" disabled={busy} title={live?.url} onClick={() => home(p.id)}><span className="product-icon" data-color={look.color}><Icon name={look.icon} size={14}/></span><b>{p.name}</b></Button>
          <small className="product-live" data-live={!!live}>{t(live ? 'Online' : 'In development')}</small>
          <Button variant="icon" className="look" data-action="product-look" title={t('Name, icon and color')} aria-label={t('Name, icon and color') + ' · ' + p.name} onClick={() => setEditing(p)}><Icon name="edit" size={13}/></Button>
        </div>
        {open && parts.filter(part => named || !part.named).map(part => {
          const note = partNote(part.id, status[p.id])
          return <Button key={part.id} className="part" data-part={part.id} data-first={part.first} data-tone={note.tone} disabled={busy} title={t(part.title) + ' · ' + t(note.text, note.params)} onClick={() => go(p.id, part.id)}>
            <Icon name={part.icon as 'code'} size={15}/><span>{t(part.title)}</span><small>{t(note.text, note.params)}</small></Button>
        })}
      </div>
    })}
    {editing && <Look key={editing.id} product={editing} close={() => setEditing(undefined)} saved={() => { setEditing(undefined); changed() }} remove={() => { setEditing(undefined); remove(editing.id) }}/>}
  </div>
}

function Look({ product, close, saved, remove }: { product: Product; close(): void; saved(): void; remove(): void }) {
  const t = useText(productNavMessages)
  const [look, setLook] = useState(() => lookOf(product)), [error, setError] = useState('')
  return <Dialog className="setup product-look" aria-label={t('Name, icon and color')} onDismiss={close}>
    <header><strong>{t('Name, icon and color')}</strong><DialogControls name="product-look" closeLabel={t('Close')}/></header>
    <form onSubmit={e => { e.preventDefault(); void window.planaria.products.look(product.id, look).then(saved, e => setError(String(e).replace(/^.*Error: /, ''))) }}>
      <label>{t('Name')}<input name="name" data-initial-focus maxLength={60} value={look.name} onChange={e => setLook({ ...look, name: e.target.value })}/></label>
      <fieldset><legend>{t('Icon')}</legend>{productIcons.map(icon => <Button key={icon} data-icon={icon} aria-label={icon} aria-pressed={look.icon === icon} onClick={() => setLook({ ...look, icon })}>
        <span className="product-icon" data-color={look.color}><Icon name={icon} size={16}/></span></Button>)}</fieldset>
      <fieldset><legend>{t('Color')}</legend>{productColors.map(color => <Button key={color} data-choose-color={color} aria-label={color} aria-pressed={look.color === color} onClick={() => setLook({ ...look, color })}>
        <span className="product-swatch" data-color={color}/></Button>)}</fieldset>
      <p>{t('Only Planaria shows this. The address, folder and repository stay as they are.')}</p>
      {error && <p className="error" role="alert">{t(error)}</p>}
      <div className="actions"><Button type="submit" variant="primary" data-action="save-look">{t('Save')}</Button><Button variant="ghost" onClick={remove}>{t('Remove from the list…')}</Button></div>
    </form>
  </Dialog>
}
