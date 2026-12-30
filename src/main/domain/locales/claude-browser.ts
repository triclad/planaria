import type { Messages } from '../language'

export const browserMessages: Messages = {
  'AI & browser': ['AI 与浏览器', 'AI 與瀏覽器'],
  'Link Chrome': ['绑定 Chrome', '連結 Chrome'],
  'Change Chrome profile': ['更换 Chrome 档案', '更換 Chrome 設定檔'],
  'Link Chrome to {name}': ['为 {name} 绑定 Chrome', '為 {name} 連結 Chrome'],
  'Choose a different Chrome profile for each workspace. Projects and service accounts stay where they are.': [
    '每个档案选择一份独立的 Chrome 个人资料。原来的项目和服务账号都会保留。', '每個設定檔選擇獨立的 Chrome 個人資料。原有的專案和服務帳號都會保留。'],
  'After a change, pair the Planaria extension again and confirm the Claude account.': [
    '更换后需要重新配对 Planaria 扩展，并核对 Claude 账号。', '更換後需要重新配對 Planaria 擴充功能，並核對 Claude 帳號。'],
  'Current': ['当前使用', '目前使用'],
  'Already linked': ['已被其他档案使用', '已由其他設定檔使用'],
  'No Chrome profiles found. Add a profile in Chrome and refresh.': [
    '未找到 Chrome 个人资料。请在 Chrome 中添加个人资料后刷新。', '找不到 Chrome 個人資料。請在 Chrome 中新增個人資料後重新整理。'],
  'Link and open': ['绑定并打开', '連結並開啟'],
  'Refresh': ['刷新', '重新整理'],
  'Cancel': ['取消', '取消'],
  'Close': ['关闭', '關閉'],
  'Checking…': ['检查中…', '檢查中…'],
  'Check again': ['重新检查', '重新檢查'],
  'Open Chrome': ['打开 Chrome', '開啟 Chrome'],
  'Not linked': ['尚未绑定', '尚未連結'],
  'Profile available': ['档案可用', '設定檔可用'],
  'Chrome profile changed or unavailable. Refresh the link.': ['Chrome 档案已更改或无法读取，请重新选择。', 'Chrome 設定檔已變更或無法讀取，請重新選擇。'],
  'Use a separate Chrome profile for each set of accounts.': ['为每组账号绑定一份独立的 Chrome 个人资料。', '為每組帳號連結獨立的 Chrome 個人資料。'],
  'Claude Code not found': ['未找到 Claude Code', '找不到 Claude Code'],
  'Sign in to Claude Code in this profile.': ['请在当前档案登录 Claude Code。', '請在目前的設定檔登入 Claude Code。'],
  'Use a Claude subscription login. API keys and setup tokens do not support the official extension.': [
    '请用 Claude 订阅账号登录。官方扩展不支持仅使用 API 密钥或 setup-token。', '請用 Claude 訂閱帳號登入。官方擴充功能不支援只使用 API 金鑰或 setup-token。'],
  'Claude Code is using another configuration folder. Check the CLI settings before continuing.': [
    'Claude Code 正在使用其他配置目录。请先检查 CLI 设置。', 'Claude Code 正在使用其他設定目錄。請先檢查 CLI 設定。'],
  'Cannot confirm the CLI account and organization. Check /status and update Claude Code if needed.': [
    '无法核对 CLI 的账号和组织。请查看 /status，必要时更新 Claude Code。', '無法核對 CLI 的帳號和組織。請查看 /status，必要時更新 Claude Code。'],
  'Sign in': ['登录', '登入'],
  'Switch sign-in': ['切换登录', '切換登入'],
  'Show sign-in': ['查看登录进度', '查看登入進度'],
  'Matches this profile’s saved account and organization': ['与本档案保存的 Claude 账号和组织一致', '與此設定檔儲存的 Claude 帳號及組織相符'],
  'Signed in · ready in the terminal': ['已登录，终端可用', '已登入，終端機可用'],
  'This Chrome is not matched with the Claude Code account yet. Only tasks where Claude uses Chrome need it.': [
    '这个 Chrome 还没有和上方的 Claude Code 账号核对。只有让 Claude 操作 Chrome 时才需要。', '這個 Chrome 還沒有和上方的 Claude Code 帳號核對。只有讓 Claude 操作 Chrome 時才需要。'],
  'This is a different account or organization. Switch back or explicitly replace the saved match.': [
    '检测到不同的 Claude 账号或组织。请切回原账号，或明确更换绑定。', '偵測到不同的 Claude 帳號或組織。請切回原帳號，或明確更換連結。'],
  'The extension connects only to a Claude Code with the same account and organization. A matching window confirms both at startup, and Planaria then saves the match.': [
    '扩展只会连接账号和组织都相同的 Claude Code。窗口匹配即表示启动时两边一致，Planaria 随后保存这份绑定。', '擴充功能只會連接帳號和組織都相同的 Claude Code。視窗相符即表示啟動時兩邊一致，Planaria 隨後儲存這份連結。'],
  'Browser access': ['浏览器控制方式', '瀏覽器控制方式'],
  'Official extension': ['Claude 官方扩展', 'Claude 官方擴充功能'],
  'Planaria controls': ['Planaria 受管模式', 'Planaria 受管模式'],
  'Install Claude extension': ['安装 Claude 扩展', '安裝 Claude 擴充功能'],
  'Update extension': ['更新扩展', '更新擴充功能'],
  'Extension settings': ['扩展设置', '擴充功能設定'],
  'Claude in Chrome installed · v{version}': ['已安装 Claude in Chrome · v{version}', '已安裝 Claude in Chrome · v{version}'],
  'Claude in Chrome v{version} needs an update.': ['Claude in Chrome v{version} 需要更新', 'Claude in Chrome v{version} 需要更新'],
  'Claude in Chrome is disabled or blocked.': ['Claude in Chrome 已停用或被阻止', 'Claude in Chrome 已停用或遭封鎖'],
  'Claude in Chrome is missing from this Chrome profile.': ['当前 Chrome 个人资料未安装 Claude 扩展', '目前的 Chrome 個人資料尚未安裝 Claude 擴充功能'],
  'Could not verify Claude in Chrome.': ['无法确认 Claude 扩展状态', '無法確認 Claude 擴充功能狀態'],
  'Link Chrome to check the Claude extension.': ['先绑定 Chrome，再检查 Claude 扩展。', '請先連結 Chrome，再檢查 Claude 擴充功能。'],
  'Update to version 1.0.36 or later to send Chrome tasks.': ['更新到 1.0.36 或更高版本后，才能发送 Chrome 操作任务。', '更新至 1.0.36 或更新版本後，才能傳送 Chrome 操作任務。'],
  'Install it here to send Chrome tasks. Planaria checks again when you return.': [
    '请在这个 Chrome 个人资料中安装扩展后再发送操作任务。返回 Planaria 时会自动重新检查。',
    '請在此 Chrome 個人資料中安裝擴充功能後再傳送操作任務。返回 Planaria 時會自動重新檢查。'],
  'Check that the official extension is installed and enabled in this profile. Chrome tasks are paused.': [
    '请在当前 Chrome 个人资料中检查并启用官方扩展。确认前不会发送 Chrome 操作任务。', '請在目前的 Chrome 個人資料中檢查並啟用官方擴充功能。確認前不會傳送 Chrome 操作任務。'],
  'In the linked Chrome profile, sign in to Claude in Chrome with the Claude Code account and organization shown above.': [
    '在绑定的 Chrome 中登录 Claude in Chrome，使用上方 Claude Code 的账号和组织。', '在連結的 Chrome 中登入 Claude in Chrome，使用上方 Claude Code 的帳號和組織。'],
  'Check and link this account': ['核对并绑定这个账号', '核對並連結這個帳號'],
  'Check and replace the saved account': ['核对并更换绑定的账号', '核對並更換連結的帳號'],
  'Send one Chrome check to Claude?': ['向 Claude 发送一次 Chrome 核对请求？', '向 Claude 傳送一次 Chrome 核對要求？'],
  'Use Chrome in this session': ['让这个会话使用 Chrome', '讓這個工作階段使用 Chrome'],
  'Claude works in the linked Chrome through its official extension. The conversation goes on.': ['Claude 通过官方扩展操作绑定的 Chrome，对话会接着继续。', 'Claude 透過官方擴充功能操作連結的 Chrome，對話會接著繼續。'],
  'This session restarts and the conversation goes on. Work that is running right now stops.': ['这个会话会重启，对话接着继续。正在进行的操作会中断。', '這個工作階段會重新啟動，對話接著繼續。正在進行的操作會中斷。'],
  'This session cannot use Chrome.': ['这个会话不能使用 Chrome。', '這個工作階段不能使用 Chrome。'],
  'The session did not stop. Stop it, then try again.': ['会话没有停下来。请先停止会话，再试一次。', '工作階段沒有停止。請先停止工作階段，再試一次。'],
  'Start and check window': ['启动并核对窗口', '啟動並核對視窗'],
  'Opening the linked Chrome window…': ['正在打开绑定的 Chrome 窗口…', '正在開啟連結的 Chrome 視窗…'],
  'One request to Claude will open a local check page and may use your plan. The session stops if the window differs or the check times out in ten minutes.': [
    '将请求 Claude 打开一次本机检查页，可能消耗订阅额度。窗口不符或十分钟内未完成核对，会停止这次会话。', '將要求 Claude 開啟一次本機檢查頁，可能使用訂閱額度。視窗不符或十分鐘內未完成核對，會停止這次工作階段。'],
  'Use /status to confirm the organization and /chrome to choose a connected browser. Check the site account before acting.': [
    '用 /status 确认组织，用 /chrome 选择连接的浏览器。操作前请核对网站当前账号。', '用 /status 確認組織，用 /chrome 選擇連線的瀏覽器。操作前請核對網站目前的帳號。'],
  'Open running session': ['返回运行中的会话', '返回執行中的工作階段'],
  'Planaria extension paired': ['Planaria 扩展已配对', 'Planaria 擴充功能已配對'],
  'Planaria extension not paired': ['Planaria 扩展尚未配对', 'Planaria 擴充功能尚未配對'],
  'Authorize one signed-in tab in the account workspace or in a product task. Only that tab is shared. Claude’s official extension stays off for managed tasks.': [
    '在账号工作台或产品任务中授权一个已登录的标签页。仅共享你选中的页面。受管任务不启用 Claude 官方扩展。', '在帳號工作台或產品任務中授權一個已登入的分頁。只分享你選取的頁面。受管任務不啟用 Claude 官方擴充功能。'],
  'Open account workspace': ['打开账号工作台', '開啟帳號工作台'],
  'Extension folder': ['扩展文件夹', '擴充功能資料夾'],
  'Checking the Chrome window. If Claude Code asks something below, answer it to continue.': [
    '正在核对 Chrome 窗口。如果下方 Claude Code 有提问，回答后会继续。', '正在核對 Chrome 視窗。如果下方 Claude Code 有提問，回答後會繼續。'],
  'Chrome window matched at startup': ['启动时 Chrome 窗口匹配', '啟動時 Chrome 視窗相符'],
  'Wrong Chrome window. Check /chrome and try again.': ['窗口不符。请核对 /chrome 后重试。', '視窗不符。請核對 /chrome 後重試。'],
  'Could not confirm the account, organization or extension during startup. Check again.': [
    '启动时无法确认账号、组织或扩展，请重新检查。', '啟動時無法確認帳號、組織或擴充功能，請重新檢查。'],
  'Window check expired. Check the extension and try again.': ['核对超时。请检查扩展后重试。', '核對逾時。請檢查擴充功能後重試。'],
  'Window check did not finish.': ['窗口核对未完成。', '視窗核對未完成。'],
  'Chrome could not keep the window marker. Return to Planaria.': ['Chrome 无法保存窗口标记，请返回 Planaria。', 'Chrome 無法儲存視窗標記，請返回 Planaria。'],
  'This Chrome profile is ready. Return to Planaria to continue.': ['Chrome 档案已就绪，请返回 Planaria 继续。', 'Chrome 設定檔已就緒，請返回 Planaria 繼續。'],
  'The Chrome window matches. Check the site account before working.': ['Chrome 窗口匹配。操作前请核对网站账号。', 'Chrome 視窗相符。操作前請核對網站帳號。'],
  'Another Chrome profile opened this page. Stop and check the extension.': [
    '打开本页的 Chrome 档案不符，请停止操作并检查扩展。', '開啟本頁的 Chrome 設定檔不符，請停止操作並檢查擴充功能。']
}
