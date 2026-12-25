import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ga4Days, ga4Templates, type Ga4Binding, type Ga4Config, type Ga4Report } from '../src/main/domain/ga4'
import { Ga4Form, Ga4Results, matchesSelection } from '../src/renderer/src/Ga4Reports'

const binding: Ga4Binding = {
  propertyId: '123456789', account: 'operator@example.invalid',
  serviceAccount: 'reader@fictional.iam.gserviceaccount.com', quotaProject: 'fictional'
}
const config: Ga4Config = { template: 'overview', days: 28 }
const events: Ga4Config = { template: 'events', days: 7 }
function fixture(overrides: Partial<Ga4Report> = {}): Ga4Report {
  const template = ga4Templates[overrides.config?.template ?? config.template]
  return {
    config, propertyId: binding.propertyId, at: Date.UTC(2026, 0, 12), timeZone: 'Asia/Singapore',
    headers: [template.dimension, ...template.metrics], rowCount: 0, rows: [],
    thresholded: false, sampled: false, otherRow: false, ...overrides
  }
}
function result(overrides: Partial<Ga4Report> = {}) {
  return renderToStaticMarkup(createElement(Ga4Results, { report: fixture(overrides) }))
}

describe('GA4 report UI', () => {
  const actions = { change: vi.fn(), save: vi.fn(), run: vi.fn(), resources: vi.fn() }

  it('offers local configuration when unbound and requires deliberate report execution', () => {
    const html = renderToStaticMarkup(createElement(Ga4Form, { config, ...actions }))
    expect(html).toContain('Bind a property')
    for (const template of Object.values(ga4Templates)) expect(html).toContain(template.title)
    for (const days of ga4Days) expect(html).toContain('Last ' + days + ' full days')
    expect(html).toContain('Through yesterday')
    expect(html).toContain('Data API quota')
    expect(html).toContain('>Save report</button>')
    expect(html).toMatch(/<button [^>]*disabled="">Run report/)
    expect(actions.run).not.toHaveBeenCalled()
  })

  it('displays the property and all participating identities, and locks editing during a read', () => {
    const form = { ...actions, config: events, binding }
    const html = renderToStaticMarkup(createElement(Ga4Form, form))
    for (const field of Object.values(binding)) expect(html).toContain(field)
    expect(html).toContain('Total users')
    expect(html).not.toContain('Active users')
    expect(html).not.toContain('disabled=""')
    const busy = renderToStaticMarkup(createElement(Ga4Form, { ...form, busy: 'run' }))
    expect(busy.match(/disabled=""/g)).toHaveLength(5)
    expect(busy).toContain('Running…')
    expect(actions.run).not.toHaveBeenCalled()
  })

  it('rejects responses for any other property, date range or template', () => {
    expect(matchesSelection(fixture(), binding, config)).toBe(true)
    expect(matchesSelection(fixture(), { ...binding, propertyId: '987654321' }, config)).toBe(false)
    expect(matchesSelection(fixture(), binding, { ...config, days: 90 })).toBe(false)
    expect(matchesSelection(fixture(), binding, { ...config, template: 'events' })).toBe(false)
  })

  it('preserves property dates and compares users within rows without adding user counts', () => {
    const html = result({ rowCount: 2, rows: [
      ['20261201', '12', '5', '42', '2.5'], ['20261202', '48', '50', '70', '3']
    ] })
    expect(html).toContain('Asia/Singapore')
    expect(html).toContain('2026-12-01')
    expect(html).toContain('2026-12-02')
    expect(html).toContain('scope="col"')
    expect(html).toContain('scope="row"')
    expect(html).toContain('width:25%')
    expect(html).toContain('width:100%')
    expect(html).toContain('>2.5</span>')
    expect(html).not.toContain('>60<')
  })

  it('exposes limits, sampling, grouping and privacy notices, and treats dimension values as text', () => {
    const html = result({ config: events, rows: [['<img src=x>', '0', '0', '0']], rowCount: 125,
      thresholded: true, sampled: true, otherRow: true })
    expect(html).toContain('1 of 125 rows')
    expect(html).toContain('low-volume')
    expect(html).toContain('sampled')
    expect(html).toContain('(other)')
    expect(html).toContain('&lt;img src=x&gt;')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('ga4-bar')
  })

  it('shows empty reports without fabricating numbers or an empty chart', () => {
    const html = result()
    expect(html).toContain('No data for this range')
    expect(html).not.toContain('<table')
  })
})
