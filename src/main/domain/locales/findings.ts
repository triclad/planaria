import type { Messages } from '../language'

/** What a reading says. Used on the page, in reports and in the text of tasks. */
export const findingMessages: Messages = {
  'No visits were counted': ['没有统计到访问', '沒有統計到造訪'],
  '{source} has no numbers for these {days} days.': ['{source} 在这 {days} 天里没有数据。', '{source} 在這 {days} 天裡沒有資料。'],
  'Open the site, accept counting and see whether the visit arrives.': ['打开网站，同意统计，看这次访问有没有记录下来。', '開啟網站，同意統計，看這次造訪有沒有記錄下來。'],
  'Too few visitors to conclude anything': ['访客太少，下不了结论', '訪客太少，下不了結論'],
  '{visitors} visitors in {days} days.': ['{days} 天里有 {visitors} 名访客。', '{days} 天裡有 {visitors} 名訪客。'],
  'Bring in visitors before changing the product because of these numbers.': ['先带来访客，再根据数据改产品。', '先帶來訪客，再根據資料改產品。'],
  'Counting may have stopped': ['统计可能中断了', '統計可能中斷了'],
  'No visitors since {since}. The week before had {usual} a day.': ['从 {since} 起没有访客，此前一周每天 {usual} 名。', '從 {since} 起沒有訪客，此前一週每天 {usual} 名。'],
  'Check first that the site opens, then the consent bar and the counting tag.': ['先确认网站能打开，再查同意栏和统计代码。', '先確認網站能開啟，再查同意列和統計代碼。'],
  'Clearly fewer visitors than the week before': ['访客比前一周明显减少', '訪客比前一週明顯減少'],
  'Clearly more visitors than the week before': ['访客比前一周明显增加', '訪客比前一週明顯增加'],
  '{after} a day in the last 7 days, {before} a day in the 7 days before.': ['最近 7 天每天 {after} 名，之前 7 天每天 {before} 名。', '最近 7 天每天 {after} 名，之前 7 天每天 {before} 名。'],
  'Look at which source and which page lost visitors, and what went online in these days.': ['看哪个来源、哪个页面少了访客，以及这几天上线了什么。', '看哪個來源、哪個頁面少了訪客，以及這幾天上線了什麼。'],
  'Find the source that brought them and do more of it.': ['找到带来访客的来源，多做一些。', '找到帶來訪客的來源，多做一些。'],
  'One day stands out': ['有一天特别突出', '有一天特別突出'],
  '{value} visitors on {day}, against {usual} on a middle day.': ['{day} 有 {value} 名访客，平常一天约 {usual} 名。', '{day} 有 {value} 名訪客，平常一天約 {usual} 名。'],
  'Find out where they came from. If they were machines, leave that day out of comparisons.': ['查清他们从哪来。如果是机器流量，对比时排除这一天。', '查清他們從哪來。如果是機器流量，對比時排除這一天。'],
  'Visitors come, but nothing counts as a result': ['有访客，但没有设定什么算成果', '有訪客，但沒有設定什麼算成果'],
  '{visitors} visitors and no key event in {days} days.': ['{days} 天里有 {visitors} 名访客，关键事件为 0。', '{days} 天裡有 {visitors} 名訪客，重要事件為 0。'],
  'Choose the one action that matters, such as a sign-up or purchase, and mark it as a key event.': ['选一个最重要的动作，例如注册或购买，把它标记为关键事件。', '選一個最重要的動作，例如註冊或購買，把它標記為重要事件。'],
  'Almost all visitors come from one source': ['几乎所有访客来自同一个来源', '幾乎所有訪客來自同一個來源'],
  '{share}% come from “{label}”.': ['{share}% 来自“{label}”。', '{share}% 來自「{label}」。'],
  'Test a second source, so that one change elsewhere cannot stop your traffic.': ['试第二个来源，避免一处变化就断了流量。', '試第二個來源，避免一處變化就斷了流量。'],
  'Two sources count very different numbers': ['两个来源的数字差得很多', '兩個來源的數字差得很多'],
  '{source}: {visitors} visitors. {other}: {against}. Both for the same number of days.': ['{source}：{visitors} 名访客。{other}：{against} 名。天数相同。', '{source}：{visitors} 名訪客。{other}：{against} 名。天數相同。'],
  'Check that both are loaded on the same pages and under the same consent.': ['检查两者是否在相同页面、相同授权条件下加载。', '檢查兩者是否在相同頁面、相同授權條件下載入。']
}
