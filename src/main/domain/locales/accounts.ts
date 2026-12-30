import type { Messages } from '../language'

export const accountsMessages: Messages = {
  'Matching resources': ['匹配的资源', '符合的資源'],
  'Copy ID · {id}': ['复制 ID · {id}', '複製 ID · {id}'],
  'ID copied': ['已复制 ID', '已複製 ID'],
  'Select the ID and copy it manually.': ['请选择 ID 后手动复制。', '請選取 ID 後手動複製。'],
  'View only': ['仅查看', '僅檢視'],
  'Accounts & connections': ['账号与连接', '帳號與連線'],
  'Infrastructure profile': ['基础设施档案', '基礎設施檔案'],
  'The infrastructure profile signs in, checks and sets the default in one place.': [
    '在“基础设施档案”里可以一次完成登录、核对和默认设置。', '在「基礎設施檔案」裡可以一次完成登入、核對與預設設定。'
  ],
  'Bound account': ['已绑定账号', '已綁定帳號'],
  'Profile default': ['档案默认账号', '設定檔預設帳號'],
  'Discovered resources': ['已发现的资源', '已找到的資源'],
  'Choose a target': ['选择目标资源', '選擇目標資源'],
  'Verify this account to list targets': ['验证账号后显示可选资源', '驗證帳號後顯示可選資源'],
  'Rebind this server in Accounts & connections.': [
    '请在“账号与连接”中重新绑定此服务器。', '請在「帳號與連線」中重新綁定此伺服器。'
  ],
  'Save or discard manual edits before using this account.': [
    '请先保存或放弃手动修改，再使用此账号。', '請先儲存或捨棄手動變更，再使用此帳號。'
  ],
  'Manual connection. Enter the target above and check the account yourself.': [
    '手动连接。请在上方输入目标资源并自行核对账号。', '手動連線。請在上方輸入目標資源並自行核對帳號。'
  ],
  'Replaces': ['将替换', '將取代'],
  'Replace product binding': ['替换产品绑定', '取代產品綁定'],
  'Bind to product': ['绑定到产品', '綁定至產品'],
  'Set up an account for this service or bind a target manually.': [
    '为此服务设置默认账号，或手动绑定资源。', '為此服務設定預設帳號，或手動綁定資源。'
  ],
  'A manual save replaces the saved account reference.': [
    '手动保存会替换已绑定的账号信息。', '手動儲存會取代已綁定的帳號資訊。'
  ],
  'Close accounts': ['关闭账号与连接', '關閉帳號與連線'],
  'Loading accounts…': ['正在加载账号…', '正在載入帳號…'],
  'Services': ['服务', '服務'],
  'Search services': ['搜索服务', '搜尋服務'],
  'Search services or accounts': ['搜索服务或账号', '搜尋服務或帳號'],
  'No matching services.': ['没有匹配的服务。', '找不到符合的服務。'],
  'Not set': ['未设置', '未設定'],
  'Unverified': ['未验证', '未驗證'],
  'Web review': ['网页核对', '網頁核對'],
  'Save and return to tab permissions': ['保存并返回网页授权', '儲存並返回分頁授權'],
  'Only the public account name is saved. To review access, choose the website task and authorize a tab in Chrome.': [
    '这里只保存公开账号名。要核对权限，请在工作台选择网页任务，再单独授权一个 Chrome 标签页。',
    '這裡只儲存公開帳號名稱。要核對權限，請在工作台選擇網頁任務，再單獨授權一個 Chrome 分頁。'
  ],
  'This name is for web review only. Choose another connection method to bind a product.': [
    '此账号名仅用于网页核对。绑定产品时，请选择其他连接方式。',
    '此帳號名稱僅供網頁核對。綁定產品時，請選擇其他連線方式。'
  ],
  'Verified': ['已验证', '已驗證'],
  'Connected': ['已连接', '已連線'],
  'Last checked {time}': ['上次核对 {time}', '上次核對 {time}'],
  'Rebind': ['重新绑定', '重新綁定'],
  'Failed': ['验证失败', '驗證失敗'],
  'Visible resources': ['可见资源', '可見資源'],
  'To use a target, open Resources in a product and select {service}.': [
    '要使用这些资源，请在产品的“基础资源”中选择 {service}。', '若要使用這些資源，請在產品的「基礎資源」中選擇 {service}。'
  ],
  'Partial list. You can enter a missing target manually in Resources.': [
    '仅显示部分资源。可以在“基础资源”中手动输入其他目标。', '僅顯示部分資源。可在「基礎資源」中手動輸入其他目標。'
  ],
  'Filter by name or ID': ['按名称或 ID 筛选', '依名稱或 ID 篩選'],
  'Filter resources': ['筛选资源', '篩選資源'],
  'No matching resources.': ['没有匹配的资源。', '找不到符合的資源。'],
  'No resources visible to this account.': ['此账号没有可见资源。', '此帳號沒有可見資源。'],
  'Expected GitHub login': ['预期的 GitHub 用户名', '預期的 GitHub 使用者名稱'],
  'Expected username or email': ['预期的用户名或邮箱', '預期的使用者名稱或電子郵件'],
  'One default per service in this profile. Each product keeps its own resource bindings.': [
    '在此配置档案中，每项服务可设一个默认账号。每个产品单独绑定资源。',
    '此設定檔的每項服務可設定一個預設帳號。每個產品各自綁定資源。'
  ],
  'Service account email': ['服务账号邮箱', '服務帳戶電子郵件'],
  'Use a public login without spaces. Never enter passwords, tokens or private keys.': [
    '请输入不含空格的公开登录名。切勿输入密码、令牌或私钥。', '請輸入不含空格的公開登入名稱。切勿輸入密碼、權杖或私鑰。'
  ],
  'The saved server changed or was removed. Check the host, then select and save a server again.': [
    '已保存的服务器有变更或已移除。请核对主机，再重新选择并保存服务器。', '已儲存的伺服器已變更或移除。請核對主機，再重新選擇並儲存伺服器。'
  ],
  'Settings changed. Discard edits and review the current account.': [
    '设置已更改。请放弃修改并检查当前账号。', '設定已變更。請捨棄變更並確認目前的帳號。'
  ],
  'Save account': ['保存账号', '儲存帳號'],
  'Unsaved changes': ['尚未保存修改', '變更尚未儲存'],
  'Save this account before signing in or verifying access.': ['请先保存账号，再登录或验证访问权限。', '請先儲存帳號，再登入或驗證存取權。'],
  'Saving…': ['正在保存…', '正在儲存…'],
  'Forget…': ['移除账号…', '移除帳號…'],
  'For direct GA4 access, also set up ADC with analytics.readonly. See Resources → Google Analytics 4.': [
    '使用个人账号直接访问 GA4 还需配置带 analytics.readonly 权限的 ADC。请查看“资源 → Google Analytics 4”。',
    '使用個人帳號直接存取 GA4 還需設定具有 analytics.readonly 權限的 ADC。請查看「資源 → Google Analytics 4」。'
  ],
  'This differs from the linked Chrome account. Check the active gcloud identity.': [
    '此账号与关联的 Chrome 账号不同，请检查当前 gcloud 身份。', '此帳號與連結的 Chrome 帳號不同，請檢查目前的 gcloud 身分。'
  ],
  'Sign in…': ['登录…', '登入…'],
  'Check identity and list resources with read-only requests. Write access stays unverified. The list is kept for 15 minutes; the account stays connected.': [
    '只读请求会核对身份并列出资源。写入权限仍未验证。资源列表保留 15 分钟，之后账号仍是已连接。',
    '唯讀請求會核對身分並列出資源。寫入權限仍未驗證。資源清單保留 15 分鐘，之後帳號仍是已連線。'
  ],
  'Verify & list resources': ['验证并列出资源', '驗證並列出資源'],
  'Checking…': ['正在验证…', '正在驗證…'],
  'Refresh resources': ['刷新资源', '重新整理資源'],
  'Manual connection · {auth}. Check this identity yourself before using it in Resources.': [
    '手动连接 · {auth}。请先自行核对身份，再在“基础资源”中使用。', '手動連線 · {auth}。請先自行核對身分，再於「基礎資源」中使用。'
  ],
  'Default saved locally. Access is unverified.': ['默认账号已保存在本机，尚未验证访问权限。', '預設帳號已儲存於本機，尚未驗證存取權。'],
  'Cancelled.': ['操作已取消。', '已取消操作。'],
  'Profile default removed. Product bindings and credentials are unchanged.': [
    '已移除默认账号。产品绑定和凭据保持不变。', '已移除預設帳號。產品綁定和憑證維持不變。'
  ],
  'Check the signed-in account in the linked Chrome.': ['请在绑定的 Chrome 里核对已登录的账号。', '請在連結的 Chrome 裡確認已登入的帳號。']
}
