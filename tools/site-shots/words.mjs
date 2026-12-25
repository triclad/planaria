// The example product in the languages of the website: Simplified, Traditional, English. The words in example/ are Simplified.
const table = [
  ['出门清单', '出門清單', 'Packing list'],
  ['测试版', '測試版', 'Test version'],
  ['选好去哪、几天，马上得到一份能打勾的行李清单。', '選好去哪、幾天，馬上得到一份能打勾的行李清單。', 'Pick where and how long, and get a packing list you can tick off.'],
  ['选好去哪、几天、会不会下雨，得到一份能打勾的行李清单。自己加的东西下次会自动带上。清单只存在浏览器里。', '選好去哪、幾天、會不會下雨，得到一份能打勾的行李清單。自己加的東西下次會自動帶上。清單只存在瀏覽器裡。', 'Pick where, how long and whether it may rain, and get a packing list you can tick off. Things you add come back next time. The list stays in the browser.'],
  ['这次去哪，带什么？', '這次去哪，帶什麼？', 'Where to, and what to pack?'],
  ['行程', '行程', 'Trip'], ['天数', '天數', 'Days'], ['可能下雨', '可能下雨', 'It may rain'], ['要出国', '要出國', 'Going abroad'],
  ['列清单', '列清單', 'Make the list'], ['已装好的数量', '已裝好的數量', 'Packed so far'], ['返程再检查一遍', '回程再檢查一遍', 'Check again for the way home'],
  ['加一样自己的东西，下次会自动带上', '加一樣自己的東西，下次會自動帶上', 'Add something of your own; it comes back next time'], ['添加', '新增', 'Add'],
  ['Planaria 发布流程的测试网站。清单只存在你的浏览器里。', 'Planaria 發布流程的示例網站。清單只存在你的瀏覽器裡。', 'An example site for Planaria’s launch guide. The list stays in your browser.'],
  ['已保存在这台设备上，不会上传。', '已儲存在這台裝置上，不會上傳。', 'Saved on this device, never uploaded.'],
  ['这个浏览器不让保存，关掉页面后清单会消失。', '這個瀏覽器不讓儲存，關掉頁面後清單會消失。', 'This browser cannot save, so the list goes when you close the page.'],
  ["'删除 '", "'刪除 '", "'Remove '"], ["'删除'", "'刪除'", "'Remove'"],
  ["'还有 '", "'還有 '", "''"], ["' 样没装'", "' 樣沒裝'", "' left to pack'"], ['都装好了，出发吧！', '都裝好了，出發吧！', 'All packed. Off you go!'], ["' 天'", "' 天'", "' days'"],
  ['周末短途', '週末短途', 'Weekend trip'], ['出差', '出差', 'Work trip'], ['海边', '海邊', 'Beach'], ['露营', '露營', 'Camping'],
  ['换洗内衣', '換洗內衣', 'Underwear'], ['睡衣', '睡衣', 'Pyjamas'], ['牙刷和洗漱包', '牙刷和盥洗包', 'Wash bag'], ['正式衣服', '正式衣服', 'Smart clothes'],
  ['笔记本电脑和电源', '筆電和電源', 'Laptop and charger'], ['名片', '名片', 'Business cards'], ['泳衣', '泳衣', 'Swimwear'], ['防晒霜', '防曬乳', 'Sunscreen'],
  ['拖鞋', '拖鞋', 'Flip-flops'], ['沙滩巾', '沙灘巾', 'Beach towel'], ['帐篷和睡袋', '帳篷和睡袋', 'Tent and sleeping bag'], ['头灯', '頭燈', 'Head torch'],
  ['驱蚊液', '防蚊液', 'Insect repellent'], ['打火机', '打火機', 'Lighter'], ['饮用水', '飲用水', 'Water'], ['身份证件', '身分證件', 'ID'],
  ['手机充电器', '手機充電器', 'Phone charger'], ['钱包和银行卡', '錢包和銀行卡', 'Wallet and cards'], ['家门钥匙', '家門鑰匙', 'House keys'], ['常用药', '常用藥', 'Medicine'],
  ['雨伞', '雨傘', 'Umbrella'], ['防水鞋', '防水鞋', 'Waterproof shoes'], ['护照和签证', '護照和簽證', 'Passport and visa'], ['转换插头', '轉換插頭', 'Plug adapter'],
  ['少量当地现金', '少量當地現金', 'Some local cash'], ['相机', '相機', 'Camera'], ["'伞'", "'傘'", "'Hat'"]
].sort((a, b) => b[0].length - a[0].length)

export const speak = (text, lang) => lang === 'zh' ? text : table.reduce((all, row) => all.replaceAll(row[0], row[lang === 'en' ? 2 : 1]), text.replace('lang="zh-CN"', lang === 'en' ? 'lang="en"' : 'lang="zh-Hant"'))

export const typed = {
  zh: { direction: '短途旅行的小工具', brief: '出门前总担心漏带东西，每次都要从头想一遍。', first: '出门清单', note: '选好行程，得到能打勾的行李清单', second: '旅行小账本', task: 'share-list', prompt: '给清单加一个分享按钮，把还没装好的东西复制成文字。', account: '演示账号（Cloudflare 替身）', studio: '我的工作室' },
  tw: { direction: '短途旅行的小工具', brief: '出門前總擔心漏帶東西，每次都要從頭想一遍。', first: '出門清單', note: '選好行程，得到能打勾的行李清單', second: '旅行小帳本', task: 'share-list', prompt: '給清單加一個分享按鈕，把還沒裝好的東西複製成文字。', account: '示範帳號（Cloudflare 替身）', studio: '我的工作室' },
  en: { direction: 'Small tools for short trips', brief: 'People worry about forgetting something and start from scratch every time.', first: 'Packing list', note: 'Pick a trip, get a list you can tick off', second: 'Trip expenses', task: 'share-list', prompt: 'Add a share button to the list that copies whatever is not packed yet as text.', account: 'Demo account (Cloudflare stand-in)', studio: 'My studio' }
}
