import type { English } from '../catalog';

type Messages = Record<keyof English['integrations'], string>;

export const integrations: Messages = {
  title: '应用与授权',
  useWithAssistant: '在 AI 助手中使用 MedKit',
  intro:
    '你可以问问药箱里的情况，也可以发一张药盒照片。AI 助手会先给你看摘要，你在对话中确认后才保存。已保存的更改可以在“连接”中撤销，你也可以选择每次更改都先在那里确认。',
  stepSignIn: '1. 登录你的 MedKit 空间',
  signedIn: '你已登录 MedKit。请继续第 2 步，把这个账号连接到 AI 助手。',
  signedOut:
    '请使用受邀的 GitHub 账号。每个人都有单独的药箱。除非你主动上传，本地记录只留在本机。',
  signIn: '登录 MedKit →',
  stepConnect: '2. 连接 AI 助手',
  chatgpt: 'ChatGPT',
  chatgptSteps:
    '在网页上打开 ChatGPT。如果你的 ChatGPT 账号或工作区已经可以使用 MedKit，选中它，再点 Connect。用同一个 GitHub 账号登录 MedKit，并看清它请求的权限。',
  chatgptPlugins: '打开 ChatGPT 插件页 ↗',
  chatgptNotListed:
    'MedKit 不在公开的插件目录中。收到 MedKit 邀请后，你可以使用网页版；要在你的 ChatGPT 账号或工作区使用插件，需要站点管理员另外安排。',
  claude: 'Claude',
  claudeSteps:
    '在 claude.ai 打开 Customize → Connectors，选择 Add custom connector（添加自定义连接器），填入下面的连接地址。设置 OAuth client 时，选择使用自己的 client，填入 client ID，client secret 留空。然后点 Connect，用同一个 GitHub 账号登录 MedKit，并看清它请求的权限。',
  connectionAddress: '连接地址',
  addressMissing: '打开 MedKit 在线网页版，就能找到连接地址。',
  clientId: 'OAuth client ID',
  claudeNotRegistered:
    '这个 MedKit 网站还没有登记 Claude。连接前，请让站点管理员添加 Claude 的回调地址（callback）。',
  claudeGuide: 'Claude 自定义连接器指南 ↗',
  permissions:
    '只是询问记录，有读取权限就够了。如果还想让 AI 助手添加或更正记录，请同时开启“允许添加和更正记录”。以后可以在“连接”中撤销授权。',
  stepAsk: '3. 开始提问或记录',
  selectMedkit:
    '在 ChatGPT 中，选择 @MedKit。在 Claude 中，点 + → Connectors，确认 MedKit 已打开。',
  promptList: '列出我的药品，并告诉我哪些库存偏低、哪些有效期需要留意。',
  promptPhoto:
    '这是一张药盒照片。请读出药品名称、成分、含量、单位、数量和有效期，看不清的地方都来问我。先给我看摘要，等我确认后再保存。',
  promptDose:
    '我在 [日期、时间和时区] 实际用了 [药品名]，用量是 [用量和单位]。先给我看摘要，等我确认后再记录这次用药。',
  checkSummary:
    '确认之前，请对照药盒核对摘要里的每一项。记录症状、标记已恢复和更正用药记录，仍会送到“连接”等你确认；如果关闭直接保存，所有更改都会送到那里。有建议或计划，不代表已经用药。',
  sharing:
    '只会共享你授权的在线记录。AI 服务商可能会保留它读取的记录和你发送的照片。不需要 MedKit API key。能否使用还受账号和工作区的限制，请先从网页版开始。',
  chatgptRequirements: 'ChatGPT 连接要求 ↗',
  otherClients: '其他 MCP 应用',
  otherClientsDetail:
    '兼容的应用可以请求访问同一个私密账号。连接前，站点管理员必须登记这个应用准确的回调地址（callback）。',
  showDetails: '显示连接详情',
  hideDetails: '收起连接详情',
  advanced:
    '请使用带 PKCE 的 OAuth，以及站点管理员提供的 client ID。绝不要把所有者密钥（owner key）或 GitHub 应用密钥粘贴到 AI 应用里。创建自定义 ChatGPT 插件，可能需要站点管理员先做设置，还可能需要符合条件的 ChatGPT 账号。',
};
