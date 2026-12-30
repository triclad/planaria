import { Button } from './ui'
import { useCallback, useEffect, useState } from 'react'
import { onlineMessages } from '../../main/domain/locales/online'
import type { Product } from '../../main/domain/model'
import type { OnlineProduct } from '../../main/domain/publish'
import { lookOf } from '../../main/domain/product-nav'
import { Icon } from './Icon'
import { useLanguage, useText } from './i18n'
import './online.css'

export const siteHost = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')

/** Which products of this window are online. Read again after each launch, merge and return to the window. */
export function useOnline(products: Product[]) {
  const [rows, setRows] = useState<OnlineProduct[]>([])
  const refresh = useCallback(() => { void window.planaria.publish.online().then(setRows, () => {}) }, [])
  useEffect(() => {
    refresh()
    const off = window.planaria.publish.subscribe(refresh)
    window.addEventListener('focus', refresh)
    return () => { off(); window.removeEventListener('focus', refresh) }
  }, [products, refresh])
  return (id?: string) => rows.find(row => row.product === id)
}

interface CardProps {
  row: OnlineProduct
  busy: boolean
  open(): void
  /** Absent where the person is already describing a change. */
  change?(): void
  update(): void
  versions(): void
  numbers?(): void
}
/** What is online now, and the ways on from here. */
export function OnlineCard({ row, busy, open, change, update, versions, numbers }: CardProps) {
  const t = useText(onlineMessages), language = useLanguage(), ahead = row.ahead ?? 0
  const time = new Date(row.at).toLocaleString(language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return <section className="surface-card online-card" data-online={row.product} data-ahead={row.ahead}>
    <h2><Icon name="check" size={15}/>{t('Online')}<small>{t('Version {version} · {time}', { version: row.version, time })}</small></h2>
    <Button className="line" data-action="open-site" title={t('Open the site')} onClick={open}><Icon name="globe"/><bdi>{siteHost(row.url)}</bdi><Icon name="external"/></Button>
    {ahead > 0 && <p>{t('{count} saved changes in the main copy are not online yet.', { count: ahead })}</p>}
    {change && <p>{t('Describe a change. The assistant works in its own copy. Preview it, then put it online: the address stays the same.')}</p>}
    <div className="actions">
      {change && <Button variant={ahead ? undefined : 'primary'} data-action="change-product" disabled={busy} onClick={change}><Icon name="edit"/>{t('Change this product')}</Button>}
      {ahead > 0 && <Button variant="primary" data-action="publish-update" disabled={busy} onClick={update}><Icon name="up"/>{t('Publish the update')}</Button>}
      {numbers && <Button data-action="online-numbers" onClick={numbers}><Icon name="chart"/>{t('See the numbers')}</Button>}
      {!ahead && <Button variant="ghost" data-action="online-versions" onClick={versions}>{t('Versions and going back')}</Button>}
    </div>
  </section>
}

/** On the first page of a profile, so a product is never further away than one click. */
export function YourProducts({ products, online, open }: { products: Product[]; online(id?: string): OnlineProduct | undefined; open(id: string): void }) {
  const t = useText(onlineMessages)
  if (!products.length) return null
  return <section className="your-products" aria-label={t('Your products')}>
    <h2>{t('Your products')}</h2>
    {products.map(product => {
      const row = online(product.id)
      return <Button key={product.id} data-product={product.id} data-live={!!row} onClick={() => open(product.id)}>
        <span className="product-icon" data-color={lookOf(product).color}><Icon name={lookOf(product).icon} size={14}/></span><b>{product.name}</b><small>{row ? t('Online') + ' · ' + siteHost(row.url) : t('Not online yet')}</small>
        <span>{t('Continue')}<Icon name="arrow" size={15}/></span></Button>
    })}
  </section>
}
