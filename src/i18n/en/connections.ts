export const connections = {
  title: 'Connections',
  useWithApps: 'Use MedKit with ChatGPT, Claude & other apps →',
  signInFailed:
    'GitHub sign-in was not completed. Try again with the GitHub account invited to this MedKit website, or use your backup access key.',
  refreshFailed: 'Connections could not be refreshed.',
  actionFailed: 'The action could not be completed.',

  // Signing in
  space: 'Your connected space',
  checking: 'Checking connection availability…',
  openHosted:
    'Open your hosted MedKit Web address to connect. This copy keeps records on this device.',
  leaveSample: 'Return to your own records in Settings before connecting.',
  signInDetail:
    'Sign in to use the same records in MedKit and authorized AI clients. Connected records are stored on this server. Changes require an internet connection.',
  otherDevice:
    'Open the same connected space on another device. GitHub sign-in keeps this device’s local records separate.',
  backupKey: 'Or use your backup access key below.',
  localRecords: 'Local records',
  keepSeparate: 'Keep separate',
  upload: 'Upload to an empty space',
  uploadDetail:
    'Connecting will upload your local medicines, doses, health history, and safety context. Local originals remain on this device. An existing connected space cannot be overwritten.',
  noUploadDetail:
    'Connecting opens server records. It does not upload or merge this device’s existing records.',
  connect: 'Connect',

  // Changes waiting for review
  pendingTitle: 'Pending changes',
  pendingDetail:
    'Changes an assistant sends for review wait here. Check the exact details before saving. Nothing is recorded until you confirm.',
  noPending: 'No changes to review.',
  timeInZone: '{time} {zone}',
  expires: 'Expires {time}',
  reviewChange: 'Review change',
  status_pending: 'Pending',
  status_applied: 'Saved',
  status_rejected: 'Rejected',
  status_expired: 'Expired',
  status_stale: 'Needs a new review',
  status_undone: 'Undone',
  confirmSave: 'Confirm and save',
  confirmNotice:
    'Confirm only what actually happened. Check the medicine, amount, and time.',
  requestFrom: 'Request from {client}',
  reject: 'Reject request',
  changeSaved: 'Your confirmed change has been saved.',
  requestRejected: 'Request rejected. No medical record was changed.',

  // Changes saved from a chat
  savedTitle: 'Saved by assistants',
  savedDetail:
    'New medicines, stock, actual doses and stock adjustments that you confirmed in an assistant’s chat. Undo keeps the entry in history and archives, discards or corrects it.',
  whenAdding: 'When an assistant adds records',
  saveDirectly: 'Save after I confirm in the chat',
  waitForReview: 'Wait for my review here',
  nothingSaved: 'Nothing saved yet.',
  details: 'Details',
  hideDetails: 'Hide details',
  undo: 'Undo',
  undone: 'Undone: {title}.',
  showAll: 'Show all {count}',

  // Clients and this device
  clientsTitle: 'Authorized clients',
  noClients:
    'No clients are connected. Add this server’s /mcp address in your AI client, then authorize access.',
  canRead: 'Can read permitted records',
  canWrite: 'Can read permitted records and add or correct records',
  endsUnused: 'Ends {date} if unused',
  scopeCabinet: 'Cabinet',
  scopeMedication: 'Medication',
  scopeHistory: 'History',
  scopeSafety: 'Safety context',
  scopeWrite: 'Change requests',
  accessRevoked:
    'Access revoked. Previously returned copies remain with the client.',
  thisDevice: 'This device',
  reconnect: 'Reconnect',
  signOutDetail:
    'Signing out removes the downloaded copy. You can also delete your local records. Server records and AI connections stay the same.',
  signOut: 'Sign out',
  deleteLocal: 'Also delete local records on this device',
  deleteWarning: 'Deletion cannot be undone.',
  localDeleteAfterSignOut:
    'You’re signed out. Your local records are still on this device.',
  reconnectTitle: 'Reconnect your space',
  signIn: 'Sign in',
} as const;
