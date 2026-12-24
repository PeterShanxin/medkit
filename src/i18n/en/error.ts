export const error = {
  // Entered values
  checkFields: 'Check the entered information.',
  notSaved: 'The change was not saved. Try again.',
  dateTimeFormat: 'Enter local time as YYYY-MM-DD HH:mm.',
  dateTimeInvalid: 'Enter a valid local date and time.',
  dateInvalid: 'Enter a valid date in YYYY-MM-DD format.',
  decimals: 'Use no more than three decimal places.',
  amountPositive: 'Enter an amount greater than zero.',
  labelIncomplete:
    'Check every ingredient and strength before confirming the label.',
  classificationSource:
    'Record the source of the OTC or prescription classification.',
  endBeforeStart: 'The end date must follow the start date.',
  timesMissing: 'Add at least one scheduled time.',
  timesRepeated: 'Each scheduled time must be unique.',
  allergiesMissing: 'List at least one allergy.',
  allergiesNotRecorded: 'Choose Recorded allergies to save the allergy list.',
  consultationNotes: 'Fill in the consultation and treatment notes.',
  contextMissing: 'Add the health context you reviewed.',
  enterQuantity: 'Enter a quantity.',
  enterPackQuantity: 'Enter the quantity, including zero if the pack is empty.',
  enterThreshold: 'Enter a low-stock threshold, including zero if needed.',
  chooseMedicine: 'Choose a medicine.',
  addMedicineFirst: 'Add a medicine to your cabinet first.',

  // Record changes
  medicineGone: 'Medicine no longer exists. Reload your records.',
  batchGone: 'Batch no longer exists. Reload your records.',
  planGone: 'Plan no longer exists. Reload your records.',
  doseGone: 'Dose no longer exists. Reload your records.',
  episodeGone: 'Episode no longer exists. Reload your records.',
  eventInFuture: 'An actual event cannot be in the future.',
  eventBeforeEpisode: 'The event cannot precede the start of this episode.',
  restoreMedicineFirst:
    'Restore this medicine before using it in a new record.',
  eventPredatesEpisode: 'The event predates this episode.',
  eventAfterRecovery:
    'The event is after recovery. Start a new episode for a recurrence.',
  doseUnitMismatch:
    'The dose unit must match the medicine unit. No conversion is assumed.',
  planOtherMedicine: 'This plan is for a different medicine.',
  planOtherUnit: 'The plan uses a different unit.',
  planFormulationChanged:
    'The formulation changed after this plan was created. Review the plan, or record the actual dose without linking this plan.',
  outcomeNeedsSchedule:
    'Only a scheduled plan can have a skipped or missed dose.',
  outcomeNeedsPlan:
    'A skipped or missed dose needs a plan and cannot reduce stock.',
  batchOtherMedicine: 'This batch is for a different medicine.',
  batchDiscarded:
    'This batch has been discarded. Record without a stock change if the dose was already taken.',
  batchInsufficient:
    'This batch has insufficient stock. Check the amount or record without a stock change.',
  chooseBatch: 'Choose a batch before reducing stock.',
  unitInUse:
    'Create a separate medicine for a different stock unit. Existing stock and plans retain their unit.',
  finishPlansFirst:
    'Complete or discontinue this medicine’s plans before archiving it.',
  acquiredInFuture: 'The acquisition date cannot be in the future.',
  editDiscardedBatch: 'Discarded batches stay in history. Add a new batch.',
  adjustDiscardedBatch: 'Add a new batch instead of changing discarded stock.',
  planUnitMismatch: 'The plan unit must match the medicine unit.',
  planFinished:
    'A finished plan stays in history. Create a new plan to restart.',
  doseAlreadyCorrected: 'This dose has already been corrected.',
  doseDidNotReduceStock: 'This dose did not reduce stock.',
  returnToDiscarded:
    'Stock cannot return to a discarded batch. Correct the record without returning stock.',
  episodeResolved: 'This episode is already resolved.',
  recoveryBeforeEvent:
    'Recovery cannot precede an associated observation or dose.',
  profileMismatch: 'The profile does not match these records.',
  changeCount: 'Submit between one and twenty related changes.',

  // Stored records that fail a check
  duplicateIds: 'The records contain duplicate identifiers.',
  medicineReference: 'A medicine reference is missing.',
  episodeReference: 'An episode reference is missing.',
  doseHistory: 'A dose has an inconsistent historical record.',
  doseCorrection: 'A dose correction has inconsistent metadata.',
  doseBatch: 'A dose has an invalid batch reference.',
  dosePlan: 'A dose has an invalid plan reference.',
  doseUnit: 'A dose unit does not match its historical record.',
  doseStock: 'Only a confirmed dose from a batch can reduce stock.',
  doseSchedule: 'A missed or skipped dose needs a scheduled plan.',
  planHistory: 'A plan has an inconsistent historical record.',
  episodeDates: 'An episode has inconsistent dates.',
  eventOutsideEpisode: 'A historical event falls outside its episode.',

  // Device storage
  storageBlocked:
    'Local storage could not open. Check your browser storage settings.',
  otherTabs: 'Close other MedKit tabs, then try again.',
  recordsUnreadable:
    'The saved records could not be read. They have not been changed.',
  recordsNotRead: 'The saved records could not be read.',
  storageWrite:
    'The change was not saved. Check available device storage and try again.',
  recordsNotDeleted: 'The records could not be deleted. Try again.',
  exportFailed:
    'The export could not be created. Your records have not changed. Try again.',
  sharingUnavailable:
    'Sharing is unavailable on this device. Try again when a sharing app is available.',
  openRecords:
    'Your records could not be opened. They have not been changed. Check device storage, close other MedKit tabs, and retry.',
  refreshRecords: 'Your records could not be refreshed. Try again.',
  loadingForm: 'Records are still loading. Reopen this form shortly.',
  loadingRetry: 'Records are still loading. Try again shortly.',
  loading: 'Records are still loading.',
  leaveSampleFirst: 'Return to your own records before connecting.',

  // Backup files
  backupNotRead:
    'The file could not be read. Check that it is saved on this device, then choose it again.',
  backupTooLarge:
    'This file is too large to be a MedKit backup. Choose a file that you saved with Export all records.',
  notBackup:
    'This is not a MedKit backup. Choose a file that you saved with Export all records.',
  backupDamaged:
    'This backup is damaged or incomplete, so it cannot be restored. Your records have not changed. Try another copy of the file.',
  backupNewer:
    'This backup comes from a newer version of MedKit. Update or reload MedKit, then try again.',
  backupSample:
    'This file holds sample data. Choose a backup of your own records.',
  copyNotSaved:
    'Your current records could not be saved as a file, so nothing was replaced. Try again.',
  restoreChanged:
    'Your records changed after this comparison was made, so nothing was replaced. The comparison is now up to date. Check it again.',
  undoUnavailable: 'This restore can no longer be undone.',
  restoreOffline:
    'Reconnect to your connected space before restoring a backup.',
  spaceUsed:
    'A backup can only go into a connected space that was never used, and this one already has saved changes. To use the backup on this device, sign out in Connections, then restore it here.',
  backupTooLargeForSpace:
    'This backup is too large for a connected space. To use it on this device, sign out in Connections, then restore it here.',
  restoreUnknown:
    'The connection was interrupted, so MedKit does not know whether the backup was restored. Refresh your records and check them before you try again.',

  // Connected space, in the browser
  cannotReach:
    'Cannot reach your connected space. Check your connection and retry.',
  notMedkit: 'This address does not provide a MedKit connected service.',
  requestFailed: 'The connected request failed. Try again.',
  sessionEnded: 'This connected session has ended.',
  accountMismatch:
    'The connected account does not match. Sign out and reconnect.',
  cacheMismatch: 'Cached account does not match.',
  savedWithoutCopy:
    'Saved online. An offline copy could not be stored on this device.',
  sessionExpired: 'Your session has expired.',
  refreshFailed: 'Refresh failed.',
  showingDownloaded:
    'Showing the last downloaded records. Changes require a connection.',
  reopenForm: 'Refresh connected records and reopen this form before saving.',
  saveUnknown:
    'Save status is unknown. Retry to check the original submission. Later edits will not be sent. Review your records before starting another entry.',
  refreshFirst: 'Refresh connected records before saving a change.',
  reconnectToDelete: 'Reconnect before deleting connected records.',
  openHostedGitHub: 'Open the hosted MedKit Web app to sign in with GitHub.',
  openHosted: 'Open the hosted MedKit Web app to connect.',
  githubNotOpened: 'GitHub sign-in could not be opened. Try signing in again.',
  signInAddress: 'The sign-in address is invalid.',

  // Connected server responses
  tooManyRequests: 'Too many requests. Try again in a minute.',
  originNotAllowed: 'This request origin is not allowed.',
  openMedkit: 'Open MedKit to confirm this action.',
  unknownRoute: 'Unknown API route.',
  invalidFields: 'Check the supplied fields and try again.',
  serverFailed:
    'The request could not be completed. No success has been confirmed.',
  spaceSignIn: 'Sign in again to access this space.',
  accessKeyInvalid: 'The access key is invalid.',
  accountChanged:
    'The signed-in account changed. Reload MedKit before continuing.',
  accountChangedRestart:
    'The signed-in account changed. Restart this connection from your AI client.',
  recordsUnavailable: 'These records are unavailable.',
  recordsTooLarge:
    'These connected records exceed the current storage limit. Export your records before adding more.',
  recordsChangedDuring:
    'Records changed during this request. Refresh and try again.',
  recordsChanged: 'Records changed. Refresh and review the change again.',
  requestIdUsed: 'This request ID was already used for a different change.',
  requestIdDifferent: 'Use a new request ID for a different change.',
  sampleUpload: 'Sample data cannot be uploaded to personal records.',
  spaceNotEmpty: 'This space already has records. Import cannot overwrite it.',
  draftExpired: 'This draft expired. Confirm a new request.',
  reviewExistingFirst: 'Review existing requests before adding more.',
  undoOnlySaved: 'Only a saved assistant change can be undone.',
  undoStockMoved:
    'Records changed after this stock adjustment. Adjust the stock in MedKit instead.',
  reviewUnavailable: 'This request is unavailable.',
  reviewDone: 'This request has already been reviewed.',
  reviewStale:
    'This request expired or records changed. Ask for a new request.',
  writeAccessEnded: 'Write access expired or was revoked.',
  writeAccessRevoked: 'Write access was revoked.',
  connectionExpired:
    'This connection request expired. Start again from your AI client.',
  selectPermission: 'Select an available permission or deny access.',
  connectionUnavailable: 'This connection is unavailable.',

  // GitHub sign-in and invitations
  githubNotConfigured: 'GitHub sign-in is not configured.',
  githubStartAgain: 'Start GitHub sign-in again in this browser.',
  githubNotCompleted: 'GitHub sign-in was not completed.',
  githubNotVerified: 'GitHub sign-in could not be verified. Start again.',
  githubIdentityChanged:
    'This GitHub identity changed. Look up the username again.',
  githubUserMissing: 'No GitHub user was found with that username.',
  githubRateLimited:
    'GitHub lookup is temporarily rate limited. Try again later.',
  githubNotChecked: 'GitHub could not be checked. Try again later.',
  invitationsNotConfigured: 'Invitations are not configured.',
  invitationNeeded:
    'This GitHub account needs an invitation from the MedKit host.',
  invitationUnavailable: 'This invitation is unavailable.',
  hostOnly: 'Only the host can manage invitations.',
  accountConfigured: 'This account is already configured by the host.',
  invitationLimit: 'This deployment has reached its invitation limit.',

  // Built-in field checks: which value to fix
  fieldRequired: 'Fill in {field}.',
  fieldTooLong: 'Shorten {field}.',
  fieldInvalid: 'Check {field}.',
  field_name: 'the medicine name',
  field_genericName: 'the generic name',
  field_aliases: 'the other names',
  field_ingredient: 'the ingredient name',
  field_strength: 'the strength',
  field_per: 'the unit quantity of the strength',
  field_form: 'the form',
  field_classificationSource: 'the classification source',
  field_quantity: 'the quantity',
  field_amount: 'the amount',
  field_lowStockAt: 'the low-stock threshold',
  field_expiresOn: 'the expiry date',
  field_acquiredOn: 'the acquisition date',
  field_location: 'the storage location',
  field_instructions: 'the instructions',
  field_times: 'the times',
  field_startOn: 'the start date',
  field_endOn: 'the end date',
  field_title: 'the episode name',
  field_symptom: 'the symptom',
  field_notes: 'the notes',
  field_diagnosis: 'the diagnosis',
  field_allergies: 'the allergies',
  field_riskNotes: 'the safety context',
  field_reason: 'the reason',
  field_at: 'the date and time',
} as const;
