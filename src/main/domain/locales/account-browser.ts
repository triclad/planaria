import type { Messages } from '../language'
import { linkChromeFirst } from '../account-browser'

export const accountBrowserMessages: Messages = {
  [linkChromeFirst]: ['请先给这个档案绑定 Chrome。登录、注册和付款页面只在那里打开。', '請先為此設定檔連結 Chrome。登入、註冊和付款頁面只在那裡開啟。'],
  'Link Chrome first': ['先绑定 Chrome', '先連結 Chrome'],
  'Link Chrome': ['绑定 Chrome', '連結 Chrome'],
  'Your progress is kept. After linking, come back here and go on.': ['进度会保留。绑定后回到这里继续。', '進度會保留。連結後回到這裡繼續。'],
  'The Local window has no Chrome of its own': ['“本机”窗口没有绑定的 Chrome', '「本機」視窗沒有連結的 Chrome'],
  'Open a profile that is linked to Chrome and add this product there. Sign-in, sign-up and payment pages open only in a linked Chrome.': [
    '请打开已绑定 Chrome 的档案，在那里添加这个产品。登录、注册和付款页面只在绑定的 Chrome 里打开。',
    '請開啟已連結 Chrome 的設定檔，在那裡加入這個產品。登入、註冊和付款頁面只在連結的 Chrome 裡開啟。'],
  'Opens in the linked Chrome: {name}': ['在绑定的 Chrome 中打开：{name}', '在連結的 Chrome 中開啟：{name}']
}
