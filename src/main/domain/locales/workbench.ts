import type { Messages } from '../language'

export const workbenchMessages: Messages = {
  'Needs review · {count}': ['待核对 {count}', '待核對 {count}'],
  'Select a service to connect it, manage access or run a Skill.': ['选择服务，管理登录、密钥和 MCP，或让 AI 执行任务。', '選擇服務，管理登入、金鑰和 MCP，或讓 AI 執行任務。'],
  'No account linked': ['尚未连接账号', '尚未連線帳號'],
  'Choose a task': ['选择任务', '選擇工作'],
  'Create an account with AI': ['用 AI 创建账号', '用 AI 建立帳號'],
  'Review connection': ['需要核对', '需要核對'],
  'Launch a tool': ['启动工具', '啟動工具'],
  'Account workspace': ['账号工作台', '帳號工作台'],
  'Resources': ['资源清单', '資源清單'],
  'Connect services': ['接入服务', '連線服務'],
  'Resume setup': ['继续接入', '繼續連線'],
  'Search services, accounts or resources': ['搜索服务、账号或资源', '搜尋服務、帳號或資源'],
  'View resources ({count})': ['查看资源（{count}）', '檢視資源（{count}）'],
  'Resources · {count}': ['{count} 项资源', '{count} 項資源'],
  'No recent resource lists': ['暂无有效的资源清单', '目前沒有有效的資源清單'],
  'Connect a service or check an existing account. Lists stay here for 15 minutes.': [
    '接入服务或重新核对已有账号后，清单会在这里保留 15 分钟。',
    '連線服務或重新核對現有帳號後，清單會在這裡保留 15 分鐘。'
  ],
  'Search covers the resources returned in the last 15 minutes. Some lists are partial.': [
    '仅搜索最近 15 分钟内已返回的资源，部分清单可能不完整。',
    '僅搜尋最近 15 分鐘內已傳回的資源，部分清單可能不完整。'
  ],
  'Open {name} in a separate window': ['在独立窗口中打开 {name}', '在獨立視窗中開啟 {name}'],
  'Manage sign-ins, API keys and MCP connections by service. Choose a task and built-in Skills guide AI through the steps.': [
    '按服务分类管理登录授权、API 密钥和 MCP 连接。选好任务，内置 Skills 会指导 AI 逐步操作。',
    '按服務類別管理登入授權、API 金鑰和 MCP 連線。選好任務，內建 Skills 會引導 AI 逐步操作。'
  ],
  'All': ['全部', '全部'],
  'Sign-in': ['登录授权', '登入授權'],
  'API keys': ['API 密钥', 'API 金鑰'],
  'MCP': ['MCP', 'MCP'],
  'Service category': ['服务分类', '服務分類'],
  'All categories': ['全部分类', '全部分類'],
  'Configured only': ['只看已配置', '只看已設定'],
  'Services · {count}': ['{count} 项服务', '{count} 項服務'],
  'Configured services · {count}': ['已配置 {count} 项服务', '已設定 {count} 項服務'],
  'MCP servers · {count}': ['{count} 个 MCP 服务器', '{count} 個 MCP 伺服器'],
  'Edit connection method': ['更改连接方式', '變更連線方式'],
  'Connect existing account': ['连接已有账号', '連線現有帳號'],
  'Account and resources': ['查看账号和资源', '查看帳號與資源'],
  'Sign-in and defaults': ['登录与默认资源', '登入與預設資源'],
  'Infrastructure account': ['基础设施账号', '基礎設施帳號'],
  'Not linked': ['未关联', '未關聯'],
  'MCP servers': ['MCP 服务器', 'MCP 伺服器'],
  'Manage servers': ['管理服务器', '管理伺服器'],
  'Add a server': ['添加服务器', '新增伺服器'],
  'Add a server, then select a service to link it. Check access in the provider’s tool.': [
    '添加服务器后，选择要关联的服务。访问权限需要在服务商的工具里核对。',
    '新增伺服器後，選擇要關聯的服務。存取權限需要在服務商的工具裡核對。'
  ],
  'Link a server': ['关联服务器', '關聯伺服器'],
  'Show all services': ['查看全部服务', '查看全部服務'],
  'Select a service to see its account and Skills.': ['选择服务，查看账号和可用的 Skills。', '選擇服務，查看帳號和可用的 Skills。'],
  'No default account': ['未设置默认账号', '尚未設定預設帳號'],
  'Default target': ['默认资源', '預設資源'],
  'Signed in as {account}': ['目前登录的是 {account}', '目前登入的是 {account}'],
  'Key saved': ['密钥已保存', '金鑰已儲存'],
  'No key': ['未保存密钥', '尚未儲存金鑰'],
  'API key': ['API 密钥', 'API 金鑰'],
  'Profile key': ['档案密钥', '設定檔金鑰'],
  'Domain token': ['域名令牌', '網域權杖'],
  'Choose a website': ['选择网站', '選擇網站'],
  'Choose a site already published to Cloudflare in this profile. Its launch guide checks the token permissions before saving.': [
    '选择当前档案中已发布到 Cloudflare 的网站。在对应的发布引导中输入令牌，Planaria 会先核对权限再保存。',
    '選擇目前設定檔中已發布到 Cloudflare 的網站。在對應的發布引導中輸入權杖，Planaria 會先核對權限再儲存。'
  ],
  'This profile has no products yet. A domain token is only needed for a live Cloudflare site.': [
    '这个档案还没有产品。只有为已发布的 Cloudflare 网站设置域名时，才需要域名令牌。',
    '這個設定檔還沒有產品。只有為已發布的 Cloudflare 網站設定網域時，才需要網域權杖。'
  ],
  'This product has no live Cloudflare site in Planaria. Choose another website.': [
    'Planaria 中没有这个产品已发布的 Cloudflare 网站。请选择其他网站。',
    'Planaria 中沒有這個產品已發布的 Cloudflare 網站。請選擇其他網站。'
  ],
  'Manage this domain token in the launch guide of the site that uses it.': [
    '在对应网站的“发布引导”里管理域名令牌。', '在對應網站的「發布引導」裡管理網域權杖。'
  ],
  'Manage key': ['管理密钥', '管理金鑰'],
  'Stored with system encryption in this profile. Saving a key does not verify access. Never paste it in an AI chat.': [
    '密钥由系统加密，保存在当前档案中。保存后仍需验证权限。请勿将密钥粘贴到 AI 对话中。',
    '金鑰由系統加密，儲存在目前的設定檔中。儲存後仍需驗證權限。請勿將金鑰貼到 AI 對話中。'
  ],
  'Choose the Google Play service account JSON file in the system file picker.': [
    '在系统文件选择器中选择 Google Play 服务账号的 JSON 文件。', '在系統檔案選擇器中選擇 Google Play 服務帳戶的 JSON 檔案。'
  ],
  'Import JSON': ['导入 JSON 文件', '匯入 JSON 檔案'],
  'Remove this profile’s saved key? Services using it may stop working.': [
    '移除当前档案中的密钥吗？使用它的服务可能无法继续工作。', '移除目前設定檔中的金鑰嗎？使用它的服務可能無法繼續運作。'
  ],
  'Confirm removal': ['确认移除', '確認移除'],
  'Cancel': ['取消', '取消'],
  'Close': ['关闭', '關閉'],
  'Guided setup': ['带我设置', '帶我設定'],
  'Edit account': ['设置账号', '設定帳號'],
  'Skills library': ['Skills 库', 'Skills 資料庫'],
  'Choose a goal and a service. Each built-in task combines several Skills. Review it before starting AI.': [
    '选好目标和服务，就能看到这次任务会用到哪些 Skills。回到工作台确认后，再启动 AI。',
    '選好目標和服務，就能看到這次任務會用到哪些 Skills。回到工作台確認後，再啟動 AI。'
  ],
  'Choose a service': ['选择服务', '選擇服務'],
  'Manage other Skills': ['管理其他 Skills', '管理其他 Skills'],
  'Review in workspace': ['在工作台查看', '在工作台查看'],
  'Skills for this service': ['此服务的 Skills', '此服務的 Skills'],
  'What do you want to do?': ['你想做什么？', '你想做什麼？'],
  'Choose a Skills task': ['选择 Skills 任务', '選擇 Skills 任務'],
  'Built-in Skills': ['内置 Skills', '內建 Skills'],
  'Check an account': ['核对账号和权限', '核對帳號與權限'],
  'Set up an API key': ['配置 API 密钥', '設定 API 金鑰'],
  'Connect an MCP server': ['连接 MCP 服务器', '連接 MCP 伺服器'],
  'Review access on a website': ['在授权网页上查看权限', '在授權網頁上查看權限'],
  'Check the saved connection': ['检查已保存的连接方式', '檢查已儲存的連線方式'],
  'Request a read-only access check': ['请你批准只读核验', '請你核准唯讀驗證'],
  'Identify what is needed to verify access': ['找出核验还缺哪些设置', '找出驗證還缺哪些設定'],
  'Open the account and review the result': ['打开账号设置，说明核验结果', '開啟帳號設定，說明驗證結果'],
  'Open the private key form': ['打开密钥设置，由你输入或导入', '開啟金鑰設定，由你輸入或匯入'],
  'Open the site selector for the domain token': ['打开网站列表，由你选择域名令牌对应的网站', '開啟網站清單，由你選擇網域權杖對應的網站'],
  'Open server settings or link a service': ['打开服务器设置或服务关联页', '開啟伺服器設定或服務關聯頁面'],
  'Prepare single-tab permission': ['打开单个标签页的授权面板', '開啟單一分頁的授權面板'],
  'Pause for your confirmation': ['停下来，等你确认', '暫停，等你確認'],
  'Let AI operate': ['让 AI 操作', '讓 AI 操作'],
  'AI can open these settings. You approve checks, enter keys and grant tab access. AI usage may cost money.': [
    'AI 可以打开这些设置。核验由你批准，密钥由你输入，网页需单独授权。使用 AI 可能产生费用。',
    'AI 可以開啟這些設定。驗證由你核准，金鑰由你輸入，網頁需另行授權。使用 AI 可能產生費用。'
  ],
  'Set up Claude Code or Codex to use AI': ['配置 Claude Code 或 Codex 后可让 AI 操作', '設定 Claude Code 或 Codex 後可讓 AI 操作'],
  'Planaria controls · selected task only': ['可操作 Planaria · 仅限所选任务', '可操作 Planaria · 僅限所選任務'],
  'AI checked the connection status.': ['AI 已读取连接状态。', 'AI 已讀取連線狀態。'],
  'Read-only check requested.': ['已请求只读核验。', '已要求唯讀驗證。'],
  'Read-only check passed.': ['只读核验已通过。', '唯讀驗證已通過。'],
  'AI opened the settings for you to review.': ['AI 已打开设置，请你核对。', 'AI 已開啟設定，請你核對。'],
  'Action stopped. Review the service in the workspace.': ['操作已停止，请回工作台核对。', '操作已停止，請回工作台核對。'],
  'Planaria access ended.': ['本次 Planaria 操作权限已结束。', '本次 Planaria 操作權限已結束。'],
  'Back to workspace': ['返回工作台', '回到工作台'],
  'Start a new task from the account workspace.': ['请从账号工作台重新开始任务。', '請從帳號工作台重新開始任務。'],
  'Review tab permission': ['查看网页授权', '查看網頁授權'],
  'Open service website': ['打开服务官网', '開啟服務官網'],
  'Save the expected service account before sharing a tab.': [
    '请先保存要使用的服务账号，再授权标签页。', '請先儲存要使用的服務帳號，再授權分頁。'
  ],
  'Check that the signed-in account matches {account}. Share only the settings tab for this service.': [
    '请核对登录账号是否为 {account}。只分享这个服务的设置标签页。', '請核對登入帳號是否為 {account}。只分享這項服務的設定分頁。'
  ],
  'The second session uses a separate permission. It can review visible access settings for up to 15 minutes. Page labels may go to the AI provider.': [
    '网页会话需要另行授权，最多可查看 15 分钟的权限设置。页面上的标题和控件文字可能会发送给 AI 服务商。',
    '網頁工作階段需要另行授權，最多可查看 15 分鐘的權限設定。頁面上的標題和控制項文字可能會傳送給 AI 服務商。'
  ],
  'The agent can read page labels and scroll. Approve each click in the extension. Text entry is disabled.': [
    'AI 可以查看页面标题和控件、滚动页面。每次点击都要你在扩展中批准，文字输入已禁用。',
    'AI 可以查看頁面標題和控制項、捲動頁面。每次點擊都要你在擴充功能中核准，文字輸入已停用。'
  ]
}
