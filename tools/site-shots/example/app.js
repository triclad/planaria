import { again, clampDays, left, makeList, restore, trips } from './packing.js'

const $ = id => document.querySelector(id)
const key = 'packing-list'
const read = () => { try { return localStorage.getItem(key) } catch { return null } }
let state = restore(read())

function save() {
  try { localStorage.setItem(key, JSON.stringify(state)); $('#note').textContent = '已保存在这台设备上，不会上传。' }
  catch { $('#note').textContent = '这个浏览器不让保存，关掉页面后清单会消失。' }
}
function row(item) {
  const li = document.createElement('li'), label = document.createElement('label'), check = document.createElement('input'), text = document.createElement('span')
  check.type = 'checkbox'; check.checked = item.done
  check.addEventListener('change', () => { item.done = check.checked; save(); count() })
  text.textContent = item.text + (item.count > 1 ? ' × ' + item.count : '')
  label.append(check, text); li.append(label)
  if (item.own) {
    const remove = document.createElement('button')
    remove.type = 'button'; remove.textContent = '删除'; remove.setAttribute('aria-label', '删除 ' + item.text)
    remove.addEventListener('click', () => {
      state.list = state.list.filter(i => i !== item); state.own = state.own.filter(t => t !== item.text)
      save(); show()
    })
    li.append(remove)
  }
  return li
}
function count() {
  const rest = left(state.list)
  $('#left').textContent = rest ? '还有 ' + rest + ' 样没装' : '都装好了，出发吧！'
  $('#left').className = rest ? '' : 'ready'
  $('#bar').max = state.list.length || 1
  $('#bar').value = state.list.length - rest
}
function show() {
  $('#packing').hidden = !state.list.length
  $('#title').textContent = state.title
  $('#items').replaceChildren(...state.list.map(row))
  count()
}

for (const [id, trip] of Object.entries(trips)) $('#trip').append(new Option(trip.name, id))
$('#plan').addEventListener('submit', event => {
  event.preventDefault()
  const days = clampDays($('#days').value), trip = $('#trip').value
  $('#days').value = days
  state.list = makeList({ trip, days, rain: $('#rain').checked, abroad: $('#abroad').checked, own: state.own })
  state.title = trips[trip].name + ' · ' + days + ' 天'
  save(); show(); $('#title').focus()
})
$('#again').addEventListener('click', () => { state.list = again(state.list); save(); show(); $('#title').focus() })
$('#add').addEventListener('submit', event => {
  event.preventDefault()
  const text = $('#entry').value.trim()
  if (!text) return
  if (!state.own.includes(text)) state.own.push(text)
  if (!state.list.some(i => i.text === text)) state.list.push({ text, count: 1, done: false, own: true })
  $('#entry').value = ''; $('#entry').focus(); save(); show()
})
show()
