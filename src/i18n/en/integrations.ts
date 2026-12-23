export const integrations = {
  title: 'Apps & access',
  useWithAssistant: 'Use MedKit with an AI assistant',
  intro:
    'Ask about your cabinet, or send a photo of a medicine package. The assistant shows you a summary and saves the entry once you confirm in the chat. You can undo any saved change in Connections, or choose to review every change there first.',
  stepSignIn: '1. Sign in to your MedKit space',
  signedIn:
    'You are signed in to MedKit. Continue to step 2 to connect this account to an assistant.',
  signedOut:
    'Use your invited GitHub account. Each person gets a separate cabinet. Local records stay on this device unless you explicitly upload them.',
  signIn: 'Sign in to MedKit →',
  stepConnect: '2. Connect an assistant',
  chatgpt: 'ChatGPT',
  chatgptSteps:
    'Open ChatGPT on the web. If MedKit is already available to your ChatGPT account or workspace, select it and choose Connect. Sign in to MedKit with the same GitHub account and review the requested permissions.',
  chatgptPlugins: 'Open ChatGPT plugins ↗',
  chatgptNotListed:
    'MedKit is not listed in the public plugin directory. A MedKit invitation gives you Web access; your host must separately arrange plugin access for your ChatGPT account or workspace.',
  claude: 'Claude',
  claudeSteps:
    'On claude.ai, open Customize → Connectors and choose Add custom connector. Enter the connection address below. For the OAuth client, choose your own client, enter the client ID and leave the client secret empty. Then choose Connect, sign in to MedKit with the same GitHub account and review the requested permissions.',
  connectionAddress: 'Connection address',
  addressMissing: 'Open the hosted Web app to find its connection address.',
  clientId: 'OAuth client ID',
  claudeNotRegistered:
    "Claude is not registered for this MedKit website yet. Ask your host to add Claude's callback before you connect.",
  claudeGuide: 'Claude custom connector guide ↗',
  permissions:
    'Read access is enough to ask about records. To prepare additions or corrections, also enable “Allow requests to add or correct records”. You can revoke access later in Connections.',
  stepAsk: '3. Ask in your message',
  selectMedkit:
    'In ChatGPT, select @MedKit. In Claude, make sure MedKit is turned on under + → Connectors.',
  promptList: 'List my medicines and show any low-stock or expiry alerts.',
  promptPhoto:
    'Here is a photo of a medicine package. Read the name, ingredients, strength, unit, quantity and expiry, ask me about anything you cannot read, show me a summary, and save it after I confirm.',
  promptDose:
    'I actually took [medicine], [amount and unit], at [date, time and time zone]. Record the dose after I confirm the summary.',
  checkSummary:
    'Check every detail in the summary against the package before you say yes. Symptoms, recoveries and dose corrections still come to Connections for your review, and so does everything if you turn direct saving off. A suggestion or plan is never a record of a dose taken.',
  sharing:
    'Only your authorized connected records are shared. Your AI provider may retain returned information and any photo you send. No MedKit API key is needed. Account and workspace restrictions apply; start on the web.',
  chatgptRequirements: 'ChatGPT connection requirements ↗',
  otherClients: 'Other MCP clients',
  otherClientsDetail:
    "Compatible clients can request access to the same private account. Your host must register the client's exact callback before connecting.",
  showDetails: 'Show connection details',
  hideDetails: 'Hide connection details',
  advanced:
    'Use OAuth with PKCE and a host-provided client ID. Never paste an owner key or the GitHub application secret into an AI client. Creating a custom ChatGPT plugin may require host setup and an eligible ChatGPT account.',
} as const;
