import { readFileSync } from 'node:fs'
import { adTag, extensionOf, minorUnits, type AdAccount, type AdPage, type AdPlatform, type AdResults, type AdTest, type Creative } from '../domain/growth'
import { amount, find, idIn, isRow, lost, rows, text, Told, type Call, type Row } from './tools'

// An ad test on one platform, through the platform's own MCP server. Building makes everything switched off; start()
// is the only step after which money can be spent, and the center asks the owner before it.
export interface DeskHost { fetch: typeof fetch; wait(ms: number): Promise<void>; now(): number }
export interface Building {
  test: AdTest
  page: AdPage
  media: { item: Creative; path: string }
  made(): AdTest['made']
  keep(more: AdTest['made']): void
  /** The day the platform itself ends the test, once it is fixed there. */
  ends(at: number): void
  /** A public address of a file, for platforms that fetch it themselves. */
  address(): Promise<string>
}
export interface AdDesk {
  places(call: Call): Promise<{ accounts: AdAccount[]; pages: AdPage[] }>
  /** Returns what the platform says is wrong with the finished ad, if anything. */
  build(call: Call, b: Building): Promise<string | undefined>
  /** Calls live() right before the first request after which money can be spent. */
  start(call: Call, test: AdTest, ends: number, live: () => void): Promise<void>
  pause(call: Call, test: AdTest): Promise<void>
  read(call: Call, test: AdTest): Promise<{ results: Omit<AdResults, 'at'>; running?: boolean }>
}

const metaName = 'Meta Ads', tiktokName = 'TikTok Ads'

export const metaDesk = (host: DeskHost): AdDesk => ({
  async places(call) {
    const all = async (tool: string, list: string) => {
      const found: Row[] = []
      let cursor: string | undefined
      for (let page = 0; page < 5; page++) {
        const answer = await call(tool, { limit: 50, ...(cursor ? { cursor } : {}) })
        if (!isRow(answer) || !Array.isArray(answer[list])) break
        found.push(...answer[list].filter(isRow))
        cursor = text(answer.next_cursor, 500) || undefined
        if (!cursor) break
      }
      return found
    }
    const accounts = (await all('ads_get_ad_accounts', 'ad_accounts')).map(a => {
      const why = a.is_ads_mcp_enabled === false ? 'Meta has not opened this account to other apps yet.' : a.account_status !== 'ACTIVE' ? 'This ad account is not active.'
        : a.has_payment_method === false ? 'This ad account has no payment method. Add it on Meta’s page.' : !amount(a.currency_offset) || !/^[A-Z]{3}$/.test(text(a.currency)) ? 'The platform did not say which currency this account uses.' : undefined
      return { id: String(a.ad_account_id ?? ''), name: text(a.ad_account_name) || String(a.ad_account_id), currency: text(a.currency, 3), offset: amount(a.currency_offset) ?? 0, ready: !why, ...(why ? { why } : {}) }
    }).filter(a => /^\d{1,32}$/.test(a.id))
    const pages = (await all('ads_get_user_pages', 'pages')).map(p => ({ id: String(p.page_id ?? ''), name: text(p.page_name) })).filter(p => /^\d{1,32}$/.test(p.id))
    return { accounts, pages }
  },
  async build(call, { test, page, media, made, keep }) {
    const account = { ad_account_id: test.account }
    const create = async (tool: string, args: Row, name: string) => {
      const answer = await call(tool, { ...account, ...args }), key = idIn(answer, name)
      if (!key) throw lost(metaName)
      const draft = !!find(answer, r => r.status === 'DRAFT'), errors = find(answer, r => Array.isArray(r.active_errors) && r.active_errors.length > 0)?.active_errors as unknown[] | undefined
      return { key, draft, problem: errors && errors.map(e => isRow(e) ? text(e.message ?? e.error_message ?? e.title, 300) : text(e, 300)).filter(Boolean).join(' ') }
    }
    if (!made().image && !made().video) keep(await metaMedia(host, call, test.account, media))
    if (!made().creative) keep({ creative: (await create('ads_create_creative', {
      page_id: page.id, link_url: test.link, primary_texts: [test.text], headlines: [test.headline], call_to_action_type: 'LEARN_MORE', name: test.name,
      url_tags: 'utm_source=meta&utm_medium=paid_social&utm_campaign=' + adTag(test.name, test.id),
      // What runs is what the owner approved here, not a version that Meta changes by itself.
      advantage_plus_creative_defaults: 'OFF', self_ai_disclosure: media.item.origin === 'made' ? 'OPT_IN' : 'OPT_OUT',
      ...(made().video ? { video_id: made().video } : { image_hash: made().image })
    }, 'creative_id')).key })
    if (!made().campaign) {
      const { key, draft } = await create('ads_create_campaign', { campaign_name: test.name, objective: 'OUTCOME_TRAFFIC', buying_type: 'AUCTION', special_ad_categories: '[]',
        campaign_lifetime_budget: minorUnits(test.budget, test.offset), hide_ui: true }, 'campaign_id')
      keep({ campaign: key, ...(draft ? { draft: true } : {}) })
    }
    if (!made().adSet) keep({ adSet: (await create('ads_create_ad_set', { campaign_id: made().campaign, ad_set_name: test.name, billing_event: 'IMPRESSIONS', optimization_goal: 'LINK_CLICKS',
      targeting: JSON.stringify({ geo_locations: { countries: test.countries } }), end_time: new Date(host.now() + test.days * 86400_000).toISOString() }, 'ad_set_id')).key })
    if (made().ad) return
    const { key, draft, problem } = await create('ads_create_ad', { ad_set_id: made().adSet, ad_name: test.name, creative: JSON.stringify({ creative_id: made().creative }), hide_ui: true }, 'ad_id')
    keep({ ad: key, ...(draft ? { draft: true } : {}) })
    return problem || undefined
  },
  async start(call, test, ends, live) {
    const { campaign, adSet, ad, draft } = test.made, account = { ad_account_id: test.account }
    if (!test.ends) await call('ads_update_entity', { ...account, entity_id: adSet, entity_type: 'ad_set', fields: JSON.stringify({ end_time: new Date(ends).toISOString() }) })
    live()
    if (draft && !test.ends) await call('ads_activate_entity', { ...account, entity_id: campaign, entity_type: 'campaign', object_ids: [campaign, adSet, ad], publish_as_active: true })
    // The campaign goes last: until then nothing below it can run.
    else for (const [entity_id, entity_type] of [[ad, 'ad'], [adSet, 'ad_set'], [campaign, 'campaign']]) await call('ads_activate_entity', { ...account, entity_id, entity_type })
  },
  async pause(call, test) {
    await call('ads_update_entity', { ad_account_id: test.account, entity_id: test.made.campaign, entity_type: 'campaign', fields: JSON.stringify({ status: 'PAUSED' }) })
  },
  async read(call, test) {
    const answer = await call('ads_get_ad_entities', { ad_account_id: test.account, level: 'campaign', object_ids: [test.made.campaign],
      fields: ['id', 'name', 'effective_status', 'amount_spent', 'impressions', 'link_click'], date_preset: 'maximum', include_additional_context: false })
    const row = find(answer, r => String(r.id ?? r.campaign_id) === test.made.campaign)
    if (!row) throw new Told('{service} has nothing to show for this test yet.', { service: metaName })
    const value = (name: string) => amount(isRow(row[name]) ? (row[name] as Row).value : row[name])
    const status = /^[A-Z_]{1,40}$/.test(text(row.effective_status)) ? text(row.effective_status) : undefined
    return { results: { spent: value('amount_spent'), impressions: value('impressions'), clicks: value('link_click'), ...(status ? { status } : {}) },
      ...(status === 'ACTIVE' ? { running: true } : status && /PAUSED/.test(status) ? { running: false } : {}) }
  }
})

async function metaMedia(host: DeskHost, call: Call, account: string, media: { item: Creative; path: string }): Promise<AdTest['made']> {
  const data = readFileSync(media.path), name = media.item.id + '.' + extensionOf(media.item.mime), refused = () => new Told('{service} refused the file.', { service: metaName })
  const answer = await call('ads_create_upload_url', { ad_account_id: account, file_name: name, mime_type: media.item.mime, file_size: data.length })
  const target = find(answer, r => typeof r.upload_url === 'string'), url = text(target?.upload_url, 4000)
  // The address comes from Meta's answer. The file and its short-lived pass go to Meta's own hosts only.
  if (!/^https:\/\/([a-z0-9-]+\.)*(facebook|fbcdn|meta)\.(com|net)\//.test(url) || !isRow(target?.upload_headers)) throw new Error('Meta gave no place to upload the file.')
  const headers = Object.fromEntries(Object.entries(target.upload_headers).map(([key, value]) => [key, String(value)])), chunk = 16 * 1024 * 1024
  let token = ''
  for (let offset = 0; offset < data.length && !token;) {
    const part = data.length > 50 * 1024 * 1024 ? data.subarray(offset, offset + chunk) : data
    const sent = await host.fetch(url, { method: 'POST', body: new Uint8Array(part), signal: AbortSignal.timeout(600_000), headers: { ...headers, 'Content-Type': 'application/octet-stream', Offset: String(offset) } })
      .catch(() => { throw new Error('The file did not reach Meta. Try again.') })
    if (sent.status !== 200 && sent.status !== 206) throw refused()
    if (sent.status === 200) token = text((await sent.json().catch(() => ({})) as Row).completion_token, 8000)
    offset += part.length
  }
  if (!token) throw refused()
  const done = await call('ads_finalize_upload', { ad_account_id: account, completion_token: token })
  if (media.item.kind === 'image') { const image = idIn(done, 'hash', 'image_hash'); if (!image) throw refused(); return { image } }
  const video = idIn(done, 'video_id')
  if (!video) throw refused()
  for (let tries = 0; tries < 60; tries++) {
    const status = find(await call('ads_get_ad_videos', { ad_account_id: account, video_ids: [video] }), r => typeof r.video_status === 'string')?.video_status
    if (status === 'ready') return { video }
    if (status === 'error' || status === 'upload_failed' || status === 'expired') throw refused()
    await host.wait(5000)
  }
  throw new Told('{service} is still working on the video. Try again in a few minutes.', { service: metaName })
}

const utc = (at: number) => new Date(at).toISOString().slice(0, 19).replace('T', ' ')
export const tiktokDesk = (host: DeskHost): AdDesk => {
  const status = (call: Call, test: AdTest, level: 'campaign' | 'adgroup' | 'ad', id: string | undefined, operation_status: 'ENABLE' | 'DISABLE') =>
    call(level + '_status_update', { advertiser_id: test.account, [level + '_ids']: [id], operation_status })
  return {
    async places(call) {
      const ids = [...new Set(rows(await call('auth_advertiser_get', {}), r => /^\d{1,32}$/.test(String(r.advertiser_id ?? ''))).map(r => String(r.advertiser_id)))].slice(0, 20)
      if (!ids.length) return { accounts: [], pages: [] }
      const details = rows(await call('advertiser_info_get', { advertiser_ids: ids, fields: ['advertiser_id', 'name', 'currency', 'status'] }), r => ids.includes(String(r.advertiser_id)))
      const accounts = details.map(a => {
        const why = a.status !== 'STATUS_ENABLE' ? 'This ad account is not active.' : !/^[A-Z]{3}$/.test(text(a.currency)) ? 'The platform did not say which currency this account uses.' : undefined
        return { id: String(a.advertiser_id), name: text(a.name) || String(a.advertiser_id), currency: text(a.currency, 3), offset: 100, ready: !why, ...(why ? { why } : {}) }
      })
      const pages: AdPage[] = []
      for (const { id } of accounts.filter(a => a.ready)) {
        const listed = rows(await call('identity_get', { advertiser_id: id, page_size: 100 }), r => typeof r.identity_id === 'string' && (r.identity_type === 'TT_USER' || r.identity_type === 'BC_AUTH_TT'))
        for (const r of listed) if (/^[A-Za-z0-9_-]{1,100}$/.test(r.identity_id as string))
          pages.push({ id: r.identity_id as string, name: text(r.display_name) || (r.identity_id as string), account: id, type: r.identity_type as string, ...(r.identity_authorized_bc_id ? { center: String(r.identity_authorized_bc_id) } : {}) })
      }
      return { accounts, pages }
    },
    async build(call, { test, page, media, made, keep, ends, address }) {
      const base = { advertiser_id: test.account }
      const create = async (tool: string, args: Row, ...names: string[]) => { const key = idIn(await call(tool, { ...base, ...args }), ...names); if (!key) throw lost(tiktokName); return key }
      const regions = rows(await call('tool_region_get', { ...base, placements: ['PLACEMENT_TIKTOK'], objective_type: 'TRAFFIC', level_range: 'TO_COUNTRY' }), r => typeof r.region_code === 'string' && r.location_id !== undefined)
      const location_ids = test.countries.map(code => {
        const region = regions.find(r => r.region_code === code && (r.level === undefined || r.level === 'COUNTRY'))
        if (!region) throw new Told('{service} does not show ads in {country} for this account.', { service: tiktokName, country: code })
        return String(region.location_id)
      })
      const name = media.item.id.slice(0, 8) + '-' + host.now()
      if (!made().video) keep({ video: await create('file_video_ad_upload', { upload_type: 'UPLOAD_BY_URL', video_url: await address(), file_name: name + '.mp4' }, 'video_id') })
      if (!made().image) {
        let cover: string | undefined
        // TikTok first has to work through the video. Until then it refuses to name a cover.
        for (let tries = 0; !cover; tries++) {
          try { cover = rows(await call('file_video_suggestcover_get', { ...base, video_id: made().video, poster_number: 1 }), r => typeof r.url === 'string' && r.url.startsWith('http'))[0]?.url as string | undefined } catch (error) { if (tries >= 30) throw error }
          if (cover) break
          if (tries >= 30) throw new Told('{service} is still working on the video. Try again in a few minutes.', { service: tiktokName })
          await host.wait(10_000)
        }
        keep({ image: await create('file_image_ad_upload', { upload_type: 'UPLOAD_BY_URL', image_url: cover, file_name: name + '.jpg' }, 'image_id') })
      }
      const request_id = String(host.now()), off = { operation_status: 'DISABLE' }
      if (!made().campaign) keep({ campaign: await create('campaign_create', { campaign_name: test.name + ' ' + test.id.slice(0, 6), objective_type: 'TRAFFIC', budget_mode: 'BUDGET_MODE_INFINITE', request_id, ...off }, 'campaign_id') })
      if (!made().adSet) {
        // TikTok's update replaces a whole ad group, so the end is fixed here and starting later does not move it.
        const from = host.now(), end = from + test.days * 86400_000
        keep({ adSet: await create('adgroup_create', { campaign_id: made().campaign, adgroup_name: test.name, promotion_type: 'WEBSITE', placement_type: 'PLACEMENT_TYPE_NORMAL', placements: ['PLACEMENT_TIKTOK'], location_ids,
          budget_mode: 'BUDGET_MODE_TOTAL', budget: test.budget, schedule_type: 'SCHEDULE_START_END', schedule_start_time: utc(from), schedule_end_time: utc(end),
          optimization_goal: 'CLICK', billing_event: 'CPC', bid_type: 'BID_TYPE_NO_BID', pacing: 'PACING_MODE_SMOOTH', ...off }, 'adgroup_id') })
        ends(end)
      }
      if (made().ad) return
      const link = new URL(test.link)
      for (const [key, value] of Object.entries({ utm_source: 'tiktok', utm_medium: 'paid_social', utm_campaign: adTag(test.name, test.id) })) link.searchParams.set(key, value)
      const answer = await call('ad_create', { ...base, adgroup_id: made().adSet, creatives: [{ ad_name: test.name, identity_type: page.type, identity_id: page.id, ...(page.center ? { identity_authorized_bc_id: page.center } : {}),
        ad_format: 'SINGLE_VIDEO', video_id: made().video, image_ids: [made().image], ad_text: test.text, call_to_action: 'LEARN_MORE', landing_page_url: link.href, ...off }] })
      const ad = String((find(answer, r => Array.isArray(r.ad_ids) && r.ad_ids.length > 0)?.ad_ids as unknown[] | undefined)?.[0] ?? idIn(answer, 'ad_id') ?? '')
      if (!/^\d{1,32}$/.test(ad)) throw lost(tiktokName)
      keep({ ad })
      return undefined
    },
    async start(call, test, _ends, live) {
      const { ad, adSet, campaign } = test.made
      live()
      // The campaign goes last: until then nothing below it can run.
      await status(call, test, 'ad', ad, 'ENABLE'); await status(call, test, 'adgroup', adSet, 'ENABLE'); await status(call, test, 'campaign', campaign, 'ENABLE')
    },
    async pause(call, test) { await status(call, test, 'campaign', test.made.campaign, 'DISABLE') },
    async read(call, test) {
      const base = { advertiser_id: test.account }, { campaign } = test.made
      const now = find(await call('campaign_get', { ...base, filtering: { campaign_ids: [campaign] }, fields: ['campaign_id', 'operation_status', 'secondary_status'] }), r => String(r.campaign_id) === campaign)
      const report = find(await call('report_integrated_get', { ...base, report_type: 'BASIC', data_level: 'AUCTION_CAMPAIGN', dimensions: ['campaign_id'], metrics: ['spend', 'impressions', 'clicks'], query_lifetime: true,
        filtering: [{ field_name: 'campaign_ids', filter_type: 'IN', filter_value: JSON.stringify([campaign]) }] }), r => isRow(r.metrics))?.metrics as Row | undefined
      if (!now && !report) throw new Told('{service} has nothing to show for this test yet.', { service: tiktokName })
      const said = text(now?.secondary_status, 60)
      return { results: { spent: amount(report?.spend), impressions: amount(report?.impressions), clicks: amount(report?.clicks), ...(/^[A-Z_]+$/.test(said) ? { status: said } : {}) },
        ...(now?.operation_status === 'ENABLE' ? { running: true } : now?.operation_status === 'DISABLE' ? { running: false } : {}) }
    }
  }
}
export const desks: Record<AdPlatform, (host: DeskHost) => AdDesk> = { meta: metaDesk, tiktok: tiktokDesk }
