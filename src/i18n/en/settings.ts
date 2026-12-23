export const settings = {
  title: 'Your space',
  description: 'A few preferences. Full ownership of your records.',
  exported: 'The export was handed to your device. Keep copies private.',
  exportFailed:
    'The export could not be created. Your records have not changed. Try again.',
  safetyContext: 'Safety context',
  editContext: 'Edit context',
  riskNotRecorded: 'Other health context not recorded.',
  appearance: 'Appearance',
  theme: 'Theme',
  themeSystem: 'Use device setting',
  themeLight: 'Light',
  themeDark: 'Dark',
  preferenceFailed: 'Your preference could not be saved. Try again.',
  records: 'Your records',
  storageConnected:
    'Saved in your connected space, with a downloaded copy on this device. Changes require a connection. Your separate local records are unchanged. MedKit does not encrypt its databases. Use a device lock and a private browser profile.',
  storageLocal:
    'Saved on this device. No account or cloud sync is required. MedKit does not encrypt its databases. Use a device lock and a private browser profile.',
  storageLimits:
    'Browser data can be removed by storage cleanup. Exports contain sensitive information. Save them privately and share only with people you trust.',
  exportAll: 'Export all records',
  consultationSummary: 'Consultation summary',
  aiAccess: 'AI & external access',
  aiAccessConnected:
    'Manage authorized clients and review their proposed changes in Connections.',
  aiAccessLocal:
    'Connect a hosted MedKit space to share records with authorized AI clients. Local record checks work offline.',
  manageConnections: 'Manage connections →',
  useWithAssistant: 'Use MedKit with an AI assistant →',
  sharedCopies:
    'Sharing an export gives its recipient a copy. Deleting your records here does not delete copies you previously shared.',
  sampleCabinet: 'Sample cabinet',
  sampleDetail:
    'Explore synthetic examples in a separate space. Your own records stay where they are.',
  returnToRecords: 'Return to my records',
  deleteConnected: 'Delete connected records',
  deleteLocal: 'Delete local records',
  deleteConnectedDetail:
    'Remove all records and pending changes from this connected space, and revoke every AI client. Other downloaded or exported copies remain. Your separate local records are unchanged. Export anything you want to keep first.',
  deleteLocalDetail:
    'Remove all medicines, plans, dose history, episodes, safety context, and audit records from this device. Export anything you want to keep first.',
  deleteAll: 'Delete all my records',
  deleteConnectedQuestion: 'Delete connected records?',
  deleteLocalQuestion: 'Delete all local records?',
  deletePermanently: 'Permanently delete',
  deleteWarning:
    'This cannot be undone. Files you exported and copies on other devices remain unchanged.',
  deleteWord: 'DELETE',
  typeDeleteLabel: 'Type {word} to confirm',
  typeDelete: 'Type {word} to confirm.',
  deletedConnected: 'Connected records deleted. AI access revoked.',
  deletedLocal: 'Your local records have been deleted.',

  // Invitations
  inviteTitle: 'Invite people',
  inviteDetail:
    'Invite a GitHub user to create their own private MedKit space. This does not share your cabinet or give them invitation-management access.',
  inviteUsername: 'GitHub username',
  inviteFind: 'Find GitHub user',
  inviteProfile: 'Check GitHub profile: {login} ↗',
  inviteUser: 'Invite {login}',
  invited:
    'Invitation enabled. Share this MedKit website with the person and ask them to sign in with their GitHub account. No message has been sent.',
  inviteNone: 'No invitations yet.',
  member_invited: 'Waiting for first sign-in',
  member_active: 'Joined',
  member_revoked: 'Access revoked',
  revokeUser: 'Revoke {login}',
  inviteLimits:
    "You can manage access here, but cannot open another person's health records through this interface. The hosting operator still controls the underlying database. Re-inviting a revoked person restores their existing space.",
  revokeQuestion: 'Revoke {login}?',
  revokeDetail:
    "This prevents sign-in, ends this person's browser sessions and AI access, and rejects pending changes. Their server records are retained. Previously downloaded or shared copies remain outside MedKit's control.",
  revoked:
    'Access revoked. Existing browser sessions and AI connections have ended.',
  tryAgain: 'Try again.',
} as const;
