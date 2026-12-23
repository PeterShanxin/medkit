/** Pages that the connected server renders for a browser. */
export const consent = {
  pageTitle: 'Connect to MedKit',
  heading: 'Connect {client}',
  introduction:
    'This client will receive the records covered by the permissions below. Its provider may process and retain returned information.',
  'scope_cabinet:read': 'Medicines and inventory',
  'scope_medication:read': 'Plans and actual doses',
  'scope_history:read': 'Symptoms and illness history',
  'scope_safety:read': 'Allergies and safety context',
  signInFirst:
    'Sign in first, then review these permissions. Your local records stay separate.',
  accessKey: 'MedKit access key',
  allowWrite: 'Allow adding and correcting records',
  allowWriteDetail:
    'After you confirm the details in the assistant’s chat, new medicines, stock, actual doses and stock adjustments are saved directly. Each one appears in MedKit Connections, where you can undo it or switch direct saving off. Symptoms, recoveries and dose corrections still need your confirmation in MedKit.',
  duration:
    'Access stays on while the assistant uses it and ends after 90 days without use. You can revoke it at any time in Connections.',
  connect: 'Connect',
  deny: 'Deny',
  failedTitle: 'Connection not completed',
} as const;
