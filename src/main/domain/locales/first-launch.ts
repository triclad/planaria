import type { Messages } from '../language'

/** Merging the version the owner tried, and making its measurement ID. Shown in the launch guide and in the main window. */
export const firstLaunchMessages: Messages = {
  'The main copy has changes that are not saved. Commit or discard them there first.': ['主副本里有没保存的改动。请先在那里提交或放弃。', '主副本裡有尚未儲存的變更。請先在那裡提交或捨棄。'],
  'The main copy is not on a branch. Switch it to the main branch first.': ['主副本不在任何分支上。请先切换到主分支。', '主副本不在任何分支上。請先切換到主分支。'],
  'The main copy is on another branch. Switch it to the main branch first.': ['主副本在别的分支上。请先切换到主分支。', '主副本在別的分支上。請先切換到主分支。'],
  'The main copy and this version changed the same lines. Nothing was merged. Let the assistant bring this worktree up to date first.': ['主副本和这一版改了同样的行，所以没有合并。请先让 AI 把这个工作树更新到最新。', '主副本和這一版改了同樣的行，所以沒有合併。請先讓 AI 把這個工作樹更新到最新。'],
  'This Firebase project has no Google Analytics yet. Turn it on once on Firebase’s page, then try again.': ['这个 Firebase 项目还没有开通 Google Analytics。请在 Firebase 的页面开通一次，然后再试。', '這個 Firebase 專案還沒有開通 Google Analytics。請在 Firebase 的頁面開通一次，然後再試。'],
  'Google did not make the measurement ID. Your Google account must own the Firebase project and may edit its Analytics account.': ['Google 没有创建衡量 ID。你的 Google 账号要是这个 Firebase 项目的所有者，并能编辑它的 Analytics 账号。', 'Google 沒有建立評估 ID。你的 Google 帳戶要是這個 Firebase 專案的擁有者，並能編輯它的 Analytics 帳戶。'],
  'Google has not made the measurement ID yet. Try again in a few minutes.': ['Google 还没生成衡量 ID。请过几分钟再试，不会重复创建。', 'Google 還沒產生評估 ID。請過幾分鐘再試，不會重複建立。'],
  'Connect Firebase in the infrastructure profile first.': ['请先在基础设施档案里连接 Firebase。', '請先在基礎設施檔案裡連接 Firebase。'],
  'Google service unavailable. Try again later.': ['Google 服务暂时不可用，请稍后再试。', 'Google 服務暫時無法使用，請稍後再試。'],
  'Google authorization expired. Reauthorize this profile.': ['Google 授权已过期，请重新登录这个档案。', 'Google 授權已過期，請重新登入這個檔案。'],
  'Unexpected Google inventory response. Try again.': ['Google 返回了意外的内容，请再试一次。', 'Google 傳回了意外的內容，請再試一次。']
}
