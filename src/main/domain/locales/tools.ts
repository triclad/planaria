import { translate, type Language, type Messages } from '../language'
import { providers } from '../resources'

const resources: Messages = {
  'Resources': ['基础资源', '基礎資源'],
  'All resources': ['全部资源', '所有資源'],
  'Cloud setup': ['云服务配置', '雲端服務設定'],
  'Analytics': ['运营数据', '營運數據'],
  'Repository': ['代码仓库', '程式碼儲存庫'],
  'Infrastructure': ['基础设施', '基礎架構'],
  'Chrome profile': ['Chrome 配置档案', 'Chrome 設定檔'],
  'Built-in': ['内置', '內建'],
  'Search resources': ['搜索资源', '搜尋資源'],
  'Search services, groups or saved targets': ['搜索服务、类别或已保存的目标', '搜尋服務、類別或已儲存的目標'],
  '{count} of {total} saved': ['已保存 {count} 项，共 {total} 项', '已儲存 {count} 項，共 {total} 項'],
  'No matches. Try a service name or clear the search.': ['没有匹配的资源。试试服务名称，或清空搜索框。', '找不到相符的資源。請輸入服務名稱，或清空搜尋欄。'],
  'Rebind': ['重新绑定', '重新綁定'],
  'API read ✓': ['API 读取成功 ✓', 'API 讀取成功 ✓'],
  'Cloud & infrastructure': ['云服务与基础设施', '雲端服務與基礎架構'],
  'Source & CI': ['代码与持续集成', '程式碼與持續整合'],
  'Hosting & edge': ['托管与边缘服务', '託管與邊緣服務'],
  'Analytics & attribution': ['分析与归因', '分析與歸因'],
  'Advertising & platforms': ['广告与开放平台', '廣告與開放平台'],
  'App stores': ['应用商店', '應用程式商店'],
  'Project ID': ['项目 ID', '專案 ID'],
  'Account ID': ['账号 ID', '帳戶 ID'],
  'Project path on GitLab.com': ['GitLab.com 上的项目路径', 'GitLab.com 上的專案路徑'],
  'Team / project slugs': ['团队 / 项目短名称', '團隊 / 專案短名稱'],
  'Property ID': ['媒体资源 ID', '資源 ID'],
  'App ID': ['应用 ID', '應用程式 ID'],
  'Ad account ID': ['广告账号 ID', '廣告帳戶 ID'],
  'Bundle ID': ['软件包 ID', '套件 ID'],
  'Package name': ['包名', '套件名稱'],
  '12 digits': ['12 位数字', '12 位數字'],
  '32 hexadecimal characters': ['32 位十六进制字符', '32 個十六進位字元'],
  'Numeric property ID': ['数字媒体资源 ID', '數字資源 ID'],
  'Numeric project ID': ['数字项目 ID', '數字專案 ID'],
  'id123456789 or org.example.app': ['id123456789 或 org.example.app', 'id123456789 或 org.example.app'],
  'Numeric ID without act_': ['数字 ID，不含 act_ 前缀', '數字 ID，不含 act_ 前綴'],
  'Numeric app ID': ['数字应用 ID', '數字應用程式 ID'],
  'IAM · service account impersonation': ['IAM · 模拟服务账号', 'IAM · 模擬服務帳戶'],
  'Google Cloud IAM': ['Google Cloud IAM 身份与访问管理', 'Google Cloud IAM 身分與存取權管理'],
  'IAM Identity Center · role': ['IAM Identity Center · 角色', 'IAM Identity Center · 角色'],
  'GitHub CLI login · GitHub App': ['GitHub CLI 登录 · GitHub App', 'GitHub CLI 登入 · GitHub App'],
  'GitLab OAuth · project access': ['GitLab OAuth · 项目访问权限', 'GitLab OAuth · 專案存取權'],
  'OAuth · scoped API token': ['OAuth · 限定权限范围的 API 令牌', 'OAuth · 限定權限範圍的 API 權杖'],
  'OAuth · team membership': ['OAuth · 团队成员资格', 'OAuth · 團隊成員資格'],
  'Google OAuth · optional service account': ['Google OAuth · 可选用服务账号', 'Google OAuth · 可選用服務帳戶'],
  'OAuth · personal API key': ['OAuth · 个人 API 密钥', 'OAuth · 個人 API 金鑰'],
  'Report access · use the reporting MCP for data, not the SDK server': [
    '报告访问权限 · 请通过报告 MCP 获取数据，SDK 服务器不提供报告数据',
    '報表存取權 · 請透過報表 MCP 取得資料，SDK 伺服器不提供報表資料'
  ],
  'Business permissions · ads_read for reporting': ['商务权限 · 查看报告需要 ads_read', '商務權限 · 查看報表需要 ads_read'],
  'App roles · permissions and review': ['应用角色 · 权限与审核', '應用程式角色 · 權限與審查'],
  'Developer team · App Store Connect roles': ['开发者团队 · App Store Connect 角色', '開發者團隊 · App Store Connect 角色'],
  'Play Console permissions · Google OAuth': ['Play Console 权限 · Google OAuth', 'Play Console 權限 · Google OAuth'],
  'Google account': ['Google 账号', 'Google 帳戶'],
  'Active gcloud user email': ['当前 gcloud 用户的邮箱', '目前 gcloud 使用者的電子郵件地址'],
  'Quota project · optional': ['配额项目 · 可选', '配額專案 · 選填'],
  'Quota project': ['配额项目', '配額專案'],
  'Cloud project ID': ['云项目 ID', '雲端專案 ID'],
  'Service account · optional': ['服务账号 · 可选', '服務帳戶 · 選填'],
  'Service account': ['服务账号', '服務帳戶'],
  'Service account email for short-lived impersonation': ['用于临时模拟身份的服务账号邮箱', '用於短期身分模擬的服務帳戶電子郵件地址'],
  'User credentials': ['用户凭据', '使用者憑證'],
  'Set up GA4 read access · {method}': ['设置 GA4 读取权限 · {method}', '設定 GA4 讀取權限 · {method}'],
  'Enable the Google Analytics Data API. In this profile’s terminal, run': [
    '启用 Google Analytics Data API。在此档案的终端中运行',
    '啟用 Google Analytics Data API。在此設定檔的終端機執行'
  ],
  ' with the Google account above.': ['，使用上方的 Google 账号登录。', '，使用上方的 Google 帳戶登入。'],
  'Enable the IAM Credentials API. The user needs Service Account Token Creator on this service account. Grant the service account Viewer on this GA4 property.': [
    '启用 IAM Credentials API。授予该用户此服务账号的 Service Account Token Creator 角色，并授予服务账号该 GA4 媒体资源的查看者（Viewer）权限。',
    '啟用 IAM Credentials API。授予該使用者此服務帳戶的 Service Account Token Creator 角色，並授予服務帳戶該 GA4 資源的檢視者（Viewer）權限。'
  ],
  'Grant the user Viewer on this property. Use your own desktop OAuth client with the same user. Replace CLIENT_FILE with its local path.': [
    '授予该用户此媒体资源的查看者（Viewer）权限。使用你自己的桌面 OAuth 客户端和同一账号登录，将 CLIENT_FILE 替换为客户端文件的本地路径。',
    '授予該使用者此資源的檢視者（Viewer）權限。請以自己的桌面版 OAuth 用戶端和同一帳戶登入，將 CLIENT_FILE 換成用戶端檔案的本機路徑。'
  ],
  'This replaces Application Default Credentials (ADC) in this profile. Use a service account above to preserve Launchkit credentials.': [
    '这会替换此档案中的应用默认凭据（ADC）。如需保留 Launchkit 凭据，请在上方填写服务账号。',
    '這會取代此設定檔的應用程式預設憑證（ADC）。如需保留 Launchkit 憑證，請在上方填寫服務帳戶。'
  ],
  'Binding saved locally. Access is unverified.': ['绑定已保存到本机。尚未验证访问权限。', '綁定已儲存於本機。尚未驗證存取權。'],
  'Unlink cancelled.': ['已取消解除绑定。', '已取消解除綁定。'],
  'Local binding removed.': ['已移除本地绑定。', '已移除本機綁定。'],
  'Check the signed-in account and target in the Planaria panel.': [
    '请在 Planaria 内核对登录账号和目标资源。', '請在 Planaria 內確認登入帳戶和目標資源。'
  ],
  'Review cancelled.': ['已取消检查。', '已取消檢查。'],
  'Last API read · {time}': ['上次 API 读取 · {time}', '上次 API 讀取 · {time}'],
  'Saved · access unverified': ['已保存 · 权限尚未验证', '已儲存 · 權限尚未驗證'],
  'No binding': ['未绑定', '未綁定'],
  'Resource target': ['目标资源', '目標資源'],
  'Connection method': ['连接方式', '連線方式'],
  'MCP server': ['MCP 服务器', 'MCP 伺服器'],
  'Access · {auth}. Enter public IDs and emails only. Keep credentials out of these fields.': [
    '授权方式 · {auth}。仅填写公开 ID 和邮箱，请勿输入凭据。',
    '授權方式 · {auth}。僅填寫公開 ID 和電子郵件地址，請勿輸入憑證。'
  ],
  '{service} · {value} in launch.yaml differs from {target} in Resources.': [
    '{service} · launch.yaml 中的 {value} 与资源中绑定的 {target} 不一致。',
    '{service} · launch.yaml 中的 {value} 與資源中綁定的 {target} 不一致。'
  ],
  'Use from manifest': ['使用清单中的值', '使用清單中的值'],
  'This Google user differs from the Chrome profile. Reports use the specified gcloud identity.': [
    '此 Google 用户与 Chrome 配置档案中的用户不同。报告将使用指定的 gcloud 身份。',
    '此 Google 使用者與 Chrome 設定檔的使用者不同。報表將使用指定的 gcloud 身分。'
  ],
  'Choose GA4 Data API to run reports in Planaria.': ['选择 GA4 Data API 即可在 Planaria 中运行报告。', '選取 GA4 Data API 即可在 Planaria 中執行報表。'],
  '{page} uses launch.yaml from the selected checkout. Conflicting targets block release actions.': [
    '“{page}”使用所选工作目录中的 launch.yaml。目标不一致时会阻止发布。', '「{page}」使用所選工作目錄中的 launch.yaml。目標不一致時會阻止發布。'
  ],
  'Saved MCP endpoint for {server} changed or is missing. Review the host and rebind before requesting a review.': [
    '{server} 已保存的 MCP 端点已变更或不存在。请核对主机并重新绑定后再请求检查。',
    '{server} 已儲存的 MCP 端點已變更或不存在。請確認主機並重新綁定後再要求檢查。'
  ],
  'Choose a server from Profile setup': ['选择档案设置中的服务器', '選取設定檔設定中的伺服器'],
  'Manage servers in Profile setup → MCP servers. Confirm the host and grant read-only access to this target.': [
    '前往“档案设置 → MCP 服务器”管理服务器。请核对主机，并仅授予目标资源的只读权限。',
    '前往「設定檔設定 → MCP 伺服器」管理伺服器。請確認主機，並僅授予目標資源的唯讀權限。'
  ],
  'Unlink…': ['解除绑定…', '解除綁定…'],
  'Discard edits': ['放弃修改', '捨棄變更'],
  'Saving…': ['正在保存…', '正在儲存…'],
  'Save binding': ['保存绑定', '儲存綁定'],
  'Service console': ['服务控制台', '服務控制台'],
  ' · Opens the service home until you save a target.': [' · 保存目标前会打开服务首页。', ' · 儲存目標前會開啟服務首頁。'],
  'Open console': ['打开控制台', '開啟控制台'],
  'Review agent': ['检查用的智能体', '負責檢查的代理程式'],
  'Review with agent…': ['让智能体检查…', '交由代理程式檢查…'],
  'Install Codex or Claude Code first. ': ['请先安装 Codex 或 Claude Code。', '請先安裝 Codex 或 Claude Code。'],
  'A review can share project context and tool results and use agent quota. CLI permissions apply. Check each tool request.': [
    '检查可能会分享项目上下文和工具结果，并消耗智能体额度。操作受 CLI 权限限制，请逐一核对工具请求。',
    '檢查可能會分享專案內容和工具結果，並消耗代理程式額度。操作受 CLI 權限限制，請逐一確認工具要求。'
  ],
  'Local to this product in {name} across all worktrees. Saving a binding does not verify access.': [
    '绑定保存在本机的“{name}”档案中，供此产品的所有工作树使用。保存时不会验证访问权限。',
    '綁定儲存於本機的「{name}」設定檔，供此產品的所有工作樹使用。儲存時不會驗證存取權。'
  ],
  'Try again': ['重试', '再試一次'],
  'Loading resources…': ['正在加载资源…', '正在載入資源…']
}


const ga4: Messages = {
  'Daily overview': ['每日概览', '每日總覽'],
  'Acquisition': ['流量获取', '流量開發'],
  'Events': ['事件', '事件'],
  'Countries': ['国家和地区', '國家和地區'],
  'Date': ['日期', '日期'],
  'Event': ['事件', '事件'],
  'Country': ['国家和地区', '國家和地區'],
  'Session channel': ['会话渠道', '工作階段管道'],
  'Active users': ['活跃用户数', '活躍使用者人數'],
  'Sessions': ['会话数', '工作階段數'],
  'Key events': ['关键事件', '重要事件'],
  'Total users': ['用户总数', '使用者總數'],
  'GA4 results': ['GA4 查询结果', 'GA4 查詢結果'],
  'Showing {count} of {total} rows': ['已显示 {count} 行，共 {total} 行', '已顯示 {count} 筆，共 {total} 筆'],
  '1 row': ['1 行', '1 筆'],
  '{count} rows': ['{count} 行', '{count} 筆'],
  'Fetched {time} · local time': ['获取时间 {time} · 本地时间', '擷取時間 {time} · 本機時間'],
  'Property time zone · {zone}': ['媒体资源时区 · {zone}', '資源時區 · {zone}'],
  'GA4 may hide low-volume rows for privacy.': ['为保护隐私，GA4 可能隐藏数据量较少的行。', '為保護隱私，GA4 可能隱藏資料量較少的列。'],
  'GA4 used sampled data.': ['GA4 使用了抽样数据。', 'GA4 使用了取樣資料。'],
  'GA4 grouped some values into the “(other)” row.': ['GA4 将部分值合并到了“(other)”行。', 'GA4 將部分值合併到「(other)」列。'],
  'No data for this range. Try a longer range or check the property in Resources.': [
    '此时间段内没有数据。请扩大日期范围，或在“基础资源”中检查媒体资源。', '這段期間沒有資料。請擴大日期範圍，或在「基礎資源」中檢查綁定的資源。'
  ],
  'Select a metric heading to compare values with the largest value shown.': [
    '选择指标列标题，即可对照当前显示的最大值比较各行数据。', '選取指標欄標題，即可對照目前顯示的最大值比較各筆資料。'
  ],
  'Report data': ['报告数据', '報表資料'],
  '{template} · {days} full days': ['{template} · {days} 个完整自然日', '{template} · {days} 個完整日曆日'],
  'Property {id}': ['媒体资源 {id}', '資源 {id}'],
  'Property · {id}': ['媒体资源 · {id}', '資源 · {id}'],
  'Product · {name}': ['产品 · {name}', '產品 · {name}'],
  'Choose a GA4 property': ['选择 GA4 媒体资源', '選擇 GA4 資源'],
  'Bind a property in Resources to run a report. You can save settings now.': [
    '在“基础资源”中绑定媒体资源后即可运行报告。现在可以先保存设置。', '在「基礎資源」中完成綁定即可執行報表。現在可以先儲存設定。'
  ],
  'Report template': ['报告模板', '報表範本'],
  'Date range': ['日期范围', '日期範圍'],
  'Last {days} full days': ['最近 {days} 个完整自然日', '最近 {days} 個完整日曆日'],
  'Through yesterday in the property’s time zone. Planaria saves only the settings locally for this product. Running a report uses GA4 Data API quota.': [
    '按媒体资源时区统计至昨天。Planaria 仅在本机保存该产品的报告设置。运行报告会消耗 GA4 Data API 配额。',
    '依資源時區統計至昨天。Planaria 僅在本機儲存此產品的報表設定。執行報表會消耗 GA4 Data API 配額。'
  ],
  'Save report': ['保存报告', '儲存報表'],
  'Running…': ['正在运行…', '執行中…'],
  'Run report': ['运行报告', '執行報表'],
  'Loading report settings…': ['正在加载报告设置…', '正在載入報表設定…'],
  'Report settings saved for this product in this profile.': ['已为此档案中的产品保存报告设置。', '已為此設定檔中的產品儲存報表設定。']
}

const setup: Messages = {
  'Profile setup': ['档案设置', '設定檔設定'],
  'Close setup': ['关闭设置', '關閉設定'],
  'Terminal': ['终端', '終端機'],
  'Industry': ['行业工作流', '產業工作流程'],
  'Local skills': ['本地技能', '本機技能'],
  'Cloud skills': ['云端技能', '雲端技能'],
  'MCP servers': ['MCP 服务器', 'MCP 伺服器'],
  'Default terminal': ['默认终端', '預設終端機'],
  'Shell': ['命令行 Shell', '命令列 Shell'],
  'External windows run the profile shell. Manage them in the terminal app. Run planaria-codex or planaria-claude to use this profile’s MCP settings.': [
    '外部窗口使用此档案的 Shell，请在终端应用中管理窗口。运行 planaria-codex 或 planaria-claude 即可使用此档案的 MCP 设置。',
    '外部視窗使用此設定檔的 Shell，請在終端機應用程式中管理視窗。執行 planaria-codex 或 planaria-claude 即可使用此設定檔的 MCP 設定。'
  ],
  'iTerm2 may ask to open a Planaria .command file. Confirm the file in this profile’s bin directory.': [
    'iTerm2 可能会提示打开 Planaria 的 .command 文件。请确认该文件位于此档案的 bin 目录中。',
    'iTerm2 可能會提示開啟 Planaria 的 .command 檔案。請確認該檔案位於此設定檔的 bin 目錄。'
  ],
  'Enable installed shell plugins': ['启用已安装的 Shell 插件', '啟用已安裝的 Shell 外掛程式'],
  'No supported plugins detected': ['未检测到支持的插件', '未偵測到支援的外掛程式'],
  'Save terminal settings': ['保存终端设置', '儲存終端機設定'],
  'Set up with an agent': ['让智能体协助设置', '請代理程式協助設定'],
  'Keep credentials out of the prompt. Review the installation plan in a new session. Your provider may charge for this request.': [
    '请勿在提示词中填写凭据。请在新会话中检查安装计划。服务商可能会对此请求收费。',
    '請勿在提示詞中填入憑證。請在新工作階段檢查安裝計畫。服務供應商可能會針對此要求收費。'
  ],
  'Check this profile’s shell integration. Install any missing Starship, fzf and zoxide plugins and enable completion, history search and syntax highlighting where supported.': [
    '检查此档案的 Shell 集成。补齐缺少的 Starship、fzf 和 zoxide 插件，并在支持的 Shell 中启用自动补全、历史搜索和语法高亮。',
    '檢查此設定檔的 Shell 整合。安裝缺少的 Starship、fzf 和 zoxide 外掛程式，並在支援的 Shell 中啟用自動完成、歷程搜尋和語法醒目提示。'
  ],
  'Setup instructions': ['设置说明', '設定說明'],
  'Setup agent': ['执行设置的智能体', '執行設定的代理程式'],
  'Start setup': ['开始设置', '開始設定'],
  'Connect trusted HTTPS servers to new Claude Code and Codex sessions. Browser tasks use a separate tool list. Authenticate in your CLI.': [
    '将受信任的 HTTPS 服务器连接到新的 Claude Code 和 Codex 会话。浏览器任务使用独立的工具列表。请在 CLI 中完成身份验证。',
    '將受信任的 HTTPS 伺服器連線至新的 Claude Code 和 Codex 工作階段。瀏覽器工作使用獨立的工具清單。請在 CLI 完成身分驗證。'
  ],
  'Let other coding tools call Planaria': ['让其他编程工具调用 Planaria', '讓其他程式開發工具呼叫 Planaria'],
  'Claude Code, Codex, Gemini CLI, OpenCode and other MCP clients on this computer can see this profile’s products and worktrees, hand tasks to each other and read the dashboards. Planaria asks you before each task and each reading. Account names and keys are never handed out.': [
    '这台电脑上的 Claude Code、Codex、Gemini CLI、OpenCode 和其他 MCP 客户端可以查看此档案的产品和工作树，互相交接任务，并读取数据看板。每次交接和每次读取，Planaria 都会先问你。账号名和密钥不会交出去。',
    '這台電腦上的 Claude Code、Codex、Gemini CLI、OpenCode 和其他 MCP 用戶端可以檢視此設定檔的產品和工作樹，互相交接工作，並讀取資料看板。每次交接和每次讀取，Planaria 都會先問你。帳號名稱和金鑰不會交出去。'
  ],
  'Allow calls to {name}': ['允许调用 {name}', '允許呼叫 {name}'],
  'New Claude Code and Codex sessions in this profile get it by themselves. For a tool in your own terminal, run its line once:': [
    '此档案里新开的 Claude Code 和 Codex 会话会自动接上。要在你自己的终端里使用，把对应的一行运行一次：',
    '此設定檔中新開的 Claude Code 和 Codex 工作階段會自動接上。要在你自己的終端機使用，請將對應的一行執行一次：'
  ],
  'Gemini CLI and OpenCode sessions in this profile need their line run once in a Planaria terminal. Planaria must be open to answer.': [
    '在此档案里使用 Gemini CLI 和 OpenCode，需要先在 Planaria 的终端里运行一次对应的行。Planaria 打开时才会应答。',
    '在此設定檔使用 Gemini CLI 和 OpenCode，需要先在 Planaria 的終端機執行一次對應的行。Planaria 開啟時才會回應。'
  ],
  'Copy the line for {tool}': ['复制 {tool} 的命令', '複製 {tool} 的指令'],
  'Copy': ['复制', '複製'],
  'Copied': ['已复制', '已複製'],
  'Let {from} hand a task to {agent}?': ['允许 {from} 把任务交给 {agent} 吗？', '允許 {from} 將工作交給 {agent} 嗎？'],
  'new worktree': ['新工作树', '新工作樹'],
  'A new session starts and uses your {agent} plan. You can watch it and stop it at any time.': [
    '会新开一个会话，并使用你的 {agent} 额度。你可以随时查看和停止。', '會新開一個工作階段，並使用你的 {agent} 額度。你可以隨時檢視和停止。'
  ],
  'Servers this profile uses': ['此档案使用的服务器', '此設定檔使用的伺服器'],
  'Disconnect': ['断开连接', '中斷連線'],
  'Add a server': ['添加服务器', '新增伺服器'],
  'Use OpenAI Docs endpoint': ['使用 OpenAI 文档端点', '使用 OpenAI 文件端點'],
  'Server name': ['服务器名称', '伺服器名稱'],
  'HTTPS endpoint': ['HTTPS 端点', 'HTTPS 端點'],
  'Use a public server URL. Never include tokens, credentials or private links.': [
    '请使用公开的服务器网址。请勿包含令牌、凭据或私有链接。', '請使用公開的伺服器網址。請勿包含權杖、憑證或私人連結。'
  ],
  'Add to profile': ['添加到档案', '加入設定檔'],
  'Install trusted skills into this profile for Codex and Claude Code. Start a new session to load them. Skills may include scripts.': [
    '为此档案中的 Codex 和 Claude Code 安装可信技能。开启新会话即可加载。技能可能包含脚本。',
    '為此設定檔中的 Codex 和 Claude Code 安裝可信任的技能。開啟新工作階段即可載入。技能可能包含指令碼。'
  ],
  'Install all four workflows': ['安装全部四个工作流', '安裝全部四個工作流程'],
  'Public owner/repository': ['公开仓库的 owner/repository', '公開儲存庫的 owner/repository'],
  'Browse GitHub': ['浏览 GitHub', '瀏覽 GitHub'],
  'Filter skills': ['筛选技能', '篩選技能'],
  'Installed': ['已安装', '已安裝'],
  'Install': ['安装', '安裝'],
  'Working…': ['处理中…', '處理中…'],
  'No skills found.': ['未找到技能。', '找不到技能。'],
  'Saved for new sessions in {name}.': ['设置已保存，将在“{name}”的新会话中生效。', '設定已儲存，將在「{name}」的新工作階段生效。'],
  'All four workflows are installed in {name}': ['已在“{name}”中安装全部四个工作流', '已在「{name}」中安裝全部四個工作流程'],
  '{skill} installed in {name}': ['已在“{name}”中安装 {skill}', '已在「{name}」中安裝 {skill}'],
  'Software development': ['软件开发', '軟體開發'],
  'Data analysis': ['数据分析', '資料分析'],
  'Growth operations': ['增长运营', '成長營運']
}


const confirmations: Messages = {
  'Unlink {service} · {name}': ['解除 {service} 绑定 · {name}', '解除 {service} 綁定 · {name}'],
  'Remove this local reference only? Cloud resources and access permissions will stay unchanged.': [
    '确定仅移除此本地绑定吗？云资源和访问权限保持不变。', '確定僅移除此本機綁定嗎？雲端資源和存取權維持不變。'
  ],
  'Request MCP review · {name}': ['请求 MCP 检查 · {name}', '要求 MCP 檢查 · {name}'],
  '{agent} can receive project context and tool results and may consume credits. Check the server, identity and each tool request. Use a read-only grant. CLI permissions apply.': [
    '{agent} 可以接收项目上下文和工具结果，可能会消耗额度。请核对服务器、身份以及每项工具请求。请仅授予只读权限。操作受 CLI 权限限制。',
    '{agent} 可接收專案內容和工具結果，可能會消耗額度。請確認伺服器、身分及每項工具要求。請僅授予唯讀權限。操作受 CLI 權限限制。'
  ],
  'Read GA4 · {name}': ['读取 GA4 · {name}', '讀取 GA4 · {name}'],
  'Google user · {account}': ['Google 用户 · {account}', 'Google 使用者 · {account}'],
  'Impersonate {account}': ['模拟服务账号 {account}', '模擬服務帳戶 {account}'],
  '{template} · last {days} full days through yesterday': [
    '{template} · 截至昨天的 {days} 个完整自然日', '{template} · 截至昨天的 {days} 個完整日曆日'
  ],
  'Verify the Google identity and query Google Analytics Data API once. Uses API quota. Results stay in this window.': [
    '将验证 Google 身份并查询一次 Google Analytics Data API。查询会消耗 API 配额。结果仅保留在此窗口中。',
    '將驗證 Google 身分並查詢一次 Google Analytics Data API。查詢會消耗 API 配額。結果僅保留在此視窗中。'
  ]
}

const errors: Messages = {
  'Choose a supported service.': ['请选择支持的服务。', '請選擇支援的服務。'],
  'Invalid binding.': ['绑定信息无效。', '綁定資訊無效。'],
  'Use the numeric GA4 property ID. Account IDs and G- measurement IDs cannot run reports.': [
    '请输入数字格式的 GA4 媒体资源 ID。账号 ID 和以 G- 开头的衡量 ID 无法用于运行报告。',
    '請輸入數字格式的 GA4 資源 ID。帳戶 ID 和以 G- 開頭的評估 ID 無法用於執行報表。'
  ],
  'Select a server configured in Profile setup.': ['请选择已在档案设置中配置的服务器。', '請選取已在設定檔設定中配置的伺服器。'],
  'Select MCP to use a server.': ['如需使用服务器，请选择 MCP。', '如需使用伺服器，請選取 MCP。'],
  'Unsupported connection method.': ['不支持此连接方式。', '不支援此連線方式。'],
  'Unknown product in this profile.': ['此档案中没有该产品。', '此設定檔中找不到該產品。'],
  'Invalid local resource settings. Check the product’s file in the profile resources folder.': [
    '本地资源设置无效。请检查此档案的 resources 文件夹中对应的产品文件。',
    '本機資源設定無效。請檢查此設定檔的 resources 資料夾中對應的產品檔案。'
  ],
  'Finish the active cloud or release operation before changing bindings.': [
    '请先完成当前的云服务操作或发布任务，再更改绑定。', '請先完成目前的雲端服務操作或發布工作，再變更綁定。'
  ],
  'No saved binding.': ['没有保存的绑定。', '沒有已儲存的綁定。'],
  'Busy or binding changed. Review again.': ['正在处理其他操作或绑定已更改。请重新核对。', '正在處理其他操作或綁定已變更。請重新確認。'],
  'Choose Codex or Claude Code.': ['请选择 Codex 或 Claude Code。', '請選擇 Codex 或 Claude Code。'],
  'MCP server missing or changed. Review the endpoint and save the binding again.': [
    'MCP 服务器不存在或已更改。请核对端点并重新保存绑定。', 'MCP 伺服器不存在或已變更。請確認端點並重新儲存綁定。'
  ],
  'Binding changed. Review again.': ['绑定已更改。请重新核对。', '綁定已變更。請重新確認。'],
  'GA4 binding changed. Reopen Analytics and review the property.': [
    'GA4 绑定已更改。请重新打开 GA4 报告并核对媒体资源。', 'GA4 綁定已變更。請重新開啟 GA4 報表並確認資源。'
  ],
  'GA4 request cancelled.': ['已取消 GA4 请求。', '已取消 GA4 要求。'],
  'Invalid GA4 binding.': ['GA4 绑定无效。', 'GA4 綁定無效。'],
  'Enter the numeric GA4 property ID, separate from the account ID and measurement ID.': [
    '请输入数字格式的 GA4 媒体资源 ID，注意与账号 ID 和衡量 ID 区分。',
    '請輸入數字格式的 GA4 資源 ID，注意區分帳戶 ID 和評估 ID。'
  ],
  'Enter the Google user email for this profile.': ['请输入此档案的 Google 用户邮箱。', '請輸入此設定檔的 Google 使用者電子郵件地址。'],
  'Enter a Google service account email for GA4.': ['请输入用于 GA4 的 Google 服务账号邮箱。', '請輸入用於 GA4 的 Google 服務帳戶電子郵件地址。'],
  'Enter a Google Cloud project ID for quota.': ['请输入用于配额的 Google Cloud 项目 ID。', '請輸入用於配額的 Google Cloud 專案 ID。'],
  'Select a supported GA4 report and period.': ['请选择支持的 GA4 报告和日期范围。', '請選擇支援的 GA4 報表和日期範圍。'],
  'Open a Planaria profile to read GA4.': ['请先打开 Planaria 配置档案，再读取 GA4。', '請先開啟 Planaria 設定檔，再讀取 GA4。'],
  'Google did not return a valid access token for this profile.': [
    'Google 未为此档案返回有效的访问令牌。', 'Google 未傳回此設定檔的有效存取權杖。'
  ],
  'Unexpected Google response. Check the GA4 report and try again.': [
    'Google 返回的数据异常。请检查 GA4 报告后重试。', 'Google 傳回的資料異常。請檢查 GA4 報表後再試一次。'
  ],
  'Google request failed or timed out. Check connectivity and try again.': [
    'Google 请求失败或超时。请检查网络后重试。', 'Google 要求失敗或逾時。請檢查網路後再試一次。'
  ],
  'Google authorization expired. Reauthorize this profile.': ['Google 授权已过期。请为此档案重新授权。', 'Google 授權已過期。請重新授權此設定檔。'],
  'Google quota exceeded. Try again later.': ['已超出 Google 配额。请稍后重试。', '已超出 Google 配額。請稍後再試。'],
  'Google service unavailable. Try again later.': ['Google 服务不可用。请稍后重试。', 'Google 服務無法使用。請稍後再試。'],
  'GA4 rejected the report. Check the property ID, dimensions and metrics.': [
    'GA4 拒绝了报告请求。请核对媒体资源 ID、维度和指标。', 'GA4 拒絕報表要求。請確認資源 ID、維度和指標。'
  ],
  'GA4 property not found. Verify the numeric property ID.': [
    '未找到 GA4 媒体资源。请核对数字媒体资源 ID。', '找不到 GA4 資源。請確認數字資源 ID。'
  ],
  'Sign in to gcloud with the bound Google user in this profile.': [
    '请在此档案中使用绑定的 Google 账号登录 gcloud。', '請在此設定檔中使用綁定的 Google 帳戶登入 gcloud。'
  ],
  'Check this profile’s Google ADC and analytics.readonly consent, or bind a service account.': [
    '请检查此档案的 Google ADC 和 analytics.readonly 授权，或绑定服务账号。',
    '請檢查此設定檔的 Google ADC 和 analytics.readonly 授權，或綁定服務帳戶。'
  ],
  'Could not verify the bound Google email. Check this profile’s gcloud login and ADC.': [
    '无法验证绑定的 Google 邮箱。请检查此档案的 gcloud 登录状态和 ADC。',
    '無法驗證綁定的 Google 電子郵件地址。請檢查此設定檔的 gcloud 登入狀態和 ADC。'
  ],
  'Check the IAM Credentials API and Service Account Token Creator permission.': [
    '请检查 IAM Credentials API 和 Service Account Token Creator 权限。',
    '請檢查 IAM Credentials API 和 Service Account Token Creator 權限。'
  ],
  'Google Analytics does not let Planaria’s reading address in yet. Open Google Analytics under Accounts and add the address shown there as a Viewer.': [
    'Google Analytics 还没有让 Planaria 的读取地址进入。请到“账号与连接”的 Google Analytics，把那里显示的地址添加为“查看者”。',
    'Google Analytics 還沒有讓 Planaria 的讀取地址進入。請到「帳號與連接」的 Google Analytics，把那裡顯示的地址新增為「檢視者」。'
  ],
  'Check the Analytics Data API, property ID, Viewer access, analytics.readonly scope and quota project.': [
    '请检查 Analytics Data API、媒体资源 ID、查看者（Viewer）权限、analytics.readonly 授权范围和配额项目。',
    '請檢查 Analytics Data API、資源 ID、檢視者（Viewer）權限、analytics.readonly 授權範圍和配額專案。'
  ],
  'Choose an available terminal and shell': ['请选择可用的终端和 Shell', '請選擇可用的終端機和 Shell'],
  'Use a unique lowercase server name and an HTTPS endpoint without credentials, query or fragment.': [
    '请使用不重复的小写服务器名称，并填写不含凭据、查询参数和片段的 HTTPS 端点。',
    '請使用不重複的小寫伺服器名稱，並填寫不含憑證、查詢參數和片段的 HTTPS 端點。'
  ],
  'Choose an external terminal': ['请选择外部终端', '請選擇外部終端機'],
  '{terminal} has not confirmed launch. Check for a prompt to run {file} or choose Built-in in Profile setup.': [
    '{terminal} 尚未确认启动。请检查是否有运行 {file} 的提示，或在档案设置中选择内置终端。',
    '{terminal} 尚未確認啟動。請檢查是否有執行 {file} 的提示，或在設定檔設定中選取內建終端機。'
  ],
  'Skill exceeds 8 MB or 200 files': ['技能大小超过 8 MB 或文件数超过 200 个', '技能大小超過 8 MB 或檔案數超過 200 個'],
  'Public GitHub request failed ({status})': ['GitHub 公开请求失败（{status}）', 'GitHub 公開要求失敗（{status}）'],
  'Skill download too large': ['技能下载内容过大', '技能下載內容過大'],
  'Enter a public owner/repository': ['请按 owner/repository 格式填写公开仓库', '請依 owner/repository 格式填寫公開儲存庫'],
  'Incomplete repository tree': ['仓库文件列表不完整', '儲存庫檔案清單不完整'],
  'Refresh the skill list first': ['请先刷新技能列表', '請先重新整理技能清單'],
  'Missing SKILL.md': ['缺少 SKILL.md 文件', '缺少 SKILL.md 檔案'],
  'Unexpected skill path': ['技能路径异常', '技能路徑異常'],
  'A skill with this name already exists. Existing files were kept.': ['已存在同名技能。已保留现有文件。', '已有同名技能。已保留現有檔案。'],
  'Invalid file in skill': ['技能中包含无效文件', '技能中包含無效檔案'],
  'fetch failed': ['请求失败，请检查网络连接。', '要求失敗，請檢查網路連線。'],
  'Could not access resource settings.': ['无法访问资源设置。', '無法存取資源設定。'],
  'Could not load the report. Check this product’s GA4 binding.': ['无法加载报告。请检查此产品的 GA4 绑定。', '無法載入報表。請檢查此產品的 GA4 綁定。'],
  'The result does not match the selected property and report. Check Resources before retrying.': [
    '结果与所选媒体资源和报告不符。请核对“基础资源”中的设置后重试。', '結果與所選資源和報表不符。請確認「基礎資源」中的設定後再試一次。'
  ]
}

// These validation errors are composed from public catalogue labels in the main process.
for (const { name, label } of Object.values(providers)) {
  const [cn, tw] = resources[label] ?? [label, label]
  errors['Enter a public ' + label.toLowerCase() + ' for ' + name + '. Never enter credentials.'] = [
    '请填写 ' + name + ' 的公开' + cn + '。请勿输入凭据。', '請填寫 ' + name + ' 的公開' + tw + '。請勿輸入憑證。'
  ]
}

export const toolsMessages: Messages = { ...resources, ...ga4, ...setup, ...confirmations, ...errors }

const ga4Labels: Record<string, string> = {
  date: 'Date', eventName: 'Event', country: 'Country', sessionDefaultChannelGroup: 'Session channel',
  activeUsers: 'Active users', sessions: 'Sessions', eventCount: 'Events', keyEvents: 'Key events', totalUsers: 'Total users'
}

export function ga4Field(language: Language, field: string) {
  return Object.hasOwn(ga4Labels, field) ? translate(language, ga4, ga4Labels[field]) : field
}

// Only match errors produced by these features. Preserve CLI output and user values.
export function toolError(language: Language, message: string) {
  if (Object.hasOwn(errors, message)) return translate(language, errors, message)
  const github = /^Public GitHub request failed \((\d{3})\)$/.exec(message)
  if (github) return translate(language, errors, 'Public GitHub request failed ({status})', { status: github[1] })
  const launch = /^(Ghostty|iTerm2) has not confirmed launch\. Check for a prompt to run (.+) or choose Built-in in Profile setup\.$/.exec(message)
  if (launch) return translate(language, errors,
    '{terminal} has not confirmed launch. Check for a prompt to run {file} or choose Built-in in Profile setup.',
    { terminal: launch[1], file: launch[2] })
  return message
}
