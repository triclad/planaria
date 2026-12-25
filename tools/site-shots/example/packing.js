// The rules of the list, without the page, so they can be tested on their own.
export const trips = {
  weekend: { name: '周末短途', items: ['换洗内衣', '睡衣', '牙刷和洗漱包'] },
  work: { name: '出差', items: ['换洗内衣', '正式衣服', '笔记本电脑和电源', '名片', '牙刷和洗漱包'] },
  beach: { name: '海边', items: ['换洗内衣', '泳衣', '防晒霜', '拖鞋', '沙滩巾', '牙刷和洗漱包'] },
  camping: { name: '露营', items: ['换洗内衣', '帐篷和睡袋', '头灯', '驱蚊液', '打火机', '饮用水'] }
}
const always = ['身份证件', '手机充电器', '钱包和银行卡', '家门钥匙', '常用药']
const perDay = new Set(['换洗内衣'])

export const clampDays = value => Math.min(30, Math.max(1, Math.round(Number(value)) || 1))

/** A new list for one trip: what everyone needs, what this trip needs, the owner's own things, all unticked. */
export function makeList({ trip, days, rain = false, abroad = false, own = [] }) {
  const kind = trips[trip] ?? trips.weekend
  const names = [...always, ...kind.items, ...(rain ? ['雨伞', '防水鞋'] : []), ...(abroad ? ['护照和签证', '转换插头', '少量当地现金'] : []), ...own]
  return [...new Set(names)].map(text => ({ text, count: perDay.has(text) ? clampDays(days) : 1, done: false, own: own.includes(text) }))
}
/** The same list for the way home: everything unticked again. */
export const again = list => list.map(item => ({ ...item, done: false }))
export const left = list => list.filter(item => !item.done).length

/** Only a list this page could have saved is used; anything else starts empty. */
export function restore(raw) {
  try {
    const saved = JSON.parse(raw)
    const own = Array.isArray(saved?.own) ? saved.own.filter(t => typeof t === 'string' && t).slice(0, 100) : []
    const list = Array.isArray(saved?.list) ? saved.list.filter(i => typeof i?.text === 'string').map(i => ({ text: i.text, count: clampDays(i.count), done: i.done === true, own: i.own === true })) : []
    return { list, own, title: typeof saved?.title === 'string' ? saved.title : '' }
  } catch { return { list: [], own: [], title: '' } }
}
