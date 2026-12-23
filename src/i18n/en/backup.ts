export const backup = {
  title: 'Backup',
  detail:
    'Clearing browser data, or losing this device, removes your records. A backup file brings them back.',
  detailConnected:
    'A backup file is your own copy, outside your connected space.',
  notEncrypted:
    'The file is not encrypted. Anyone who opens it can read all your records, so keep it private.',
  lastExport: 'Last export: {date}',
  neverExported: 'These records have not been exported yet.',
  exportAll: 'Export all records',
  restore: 'Restore from backup',
  matches:
    'This backup matches your current records. There is nothing to restore.',
  restored: 'Your records are now the ones from the backup of {date}.',
  undone: 'The restore was undone. Your earlier records are back.',
  undoDetail:
    'You restored a backup on {date}. You can go back to your earlier records until {until}.',
  undo: 'Undo restore',

  // What a restore or an undo changes
  from: 'Exported {time}',
  now: 'Now',
  after: 'After',
  kind_medicines: 'Medicines',
  kind_batches: 'Batches',
  kind_regimens: 'Plans',
  kind_doses: 'Doses',
  kind_episodes: 'Episodes',
  kind_observations: 'Symptoms',
  kind_consultations: 'Consultations',
  change_added: '{count} added',
  change_changed: '{count} changed',
  change_removed: '{count} removed',
  safety_added: 'Added',
  safety_replaced: 'Changed',
  safety_removed: 'Some entries removed',
  removedNotice:
    'Some records on this device are not in the backup. They will be removed.',
  removedMedicines: 'Medicines to be removed: {names}',
  replaceDetail:
    'The backup replaces everything on this device. Nothing is merged. MedKit first saves your current records as a file. You can also undo the restore for {days} days.',
  fillDetail:
    'There are no records on this device yet. You can undo the restore for {days} days.',
  spaceDetail:
    'This connected space is empty. It can take a backup only once, and you cannot undo it. Check that this is the right file.',
  undoEnds:
    'You changed records after the last restore. If you continue, you can go back to your current records, but no longer to the ones before that restore.',
  replace: 'Replace my records',
  fill: 'Restore records',
  undoQuestion: 'Undo the restore?',
  undoReplaces:
    'Your records from before the restore on {date} replace the current ones.',
  undoRemovedNotice:
    'Some current records were not there before the restore. They will be removed.',
  undoChanged:
    'You changed records after the restore, and the undo removes those changes. MedKit first saves your current records as a file.',
} as const;
