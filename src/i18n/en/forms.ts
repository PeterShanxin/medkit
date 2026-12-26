export const forms = {
  // Shared by several forms
  medicine: 'Medicine',
  unitFallback: 'unit',
  quantityIn: 'Quantity ({unit})',
  expiryDateOptional: 'Expiry date (optional)',
  relatedEpisode: 'Related episode',
  noEpisode: 'No episode',
  symptom: 'Symptom',
  notes: 'Notes',
  notesOptional: 'Notes (optional)',

  // Record a dose
  submit_taken: 'Confirm dose taken',
  submit_skipped: 'Record skipped dose',
  submit_missed: 'Record missed dose',
  amountIn: 'Amount ({unit})',
  enterAmount: 'Enter the amount.',
  amountPlaceholder: 'Amount actually taken',
  doseOutcome: 'Dose outcome',
  doseAt: 'When (local time)',
  plannedTime: 'Planned time: {time}',
  inventoryBatch: 'Inventory batch',
  noBatch: 'No batch / stock unchanged',
  unspecifiedLocation: 'Unspecified location',
  expiresOn: 'expires {date}',
  expiryUnknown: 'expiry unknown',
  laterBatchNotice:
    'This batch was acquired after the dose. Check the batch or date.',
  expiredBatchNotice:
    'This batch was expired at the entered time. This form records what already happened; it does not recommend taking it.',
  deductStock: 'Deduct this amount from the selected batch',
  resolvedEpisode: '{title} (resolved)',
  doseNotes: 'Notes, effects, or side effects (optional)',
  takenLimit:
    'Confirm only a dose you actually took. Plans do not create dose records.',
  notTakenLimit: 'This records an outcome only. Inventory will not change.',

  // Correct a dose
  correctDoseTitle: 'Correct dose record',
  whatIsWrong: 'Correction',
  reasonEdited: 'Edit details',
  reasonRemoved: 'Void record',
  noBatchReturns: 'No batch / {amount} returned to stock',
  notDeductedReturns: 'The {amount} deducted before returns to stock.',
  countedHint:
    'The quantity of this batch was entered after the dose was recorded, so it stays as it is.',
  stockChanged:
    'The stock of this batch has just changed. Close this form and open it again.',
  defaultReason: 'Details corrected',
  defaultReasonRemoved: 'Recorded by mistake',
  submitCorrection: 'Save correction',
  voidRecord: 'Void this record',
  nothingChanged: 'Nothing has changed yet. Edit the record, then save.',
  correctionNotice:
    'MedKit saves the corrected record and updates the stock. The old record stays in history, marked as corrected.',
  voidNotice: 'The record stays in history, marked as corrected.',
  correctionReason: 'Reason for correction (optional)',
  recordVoided: 'Record voided: {medicine}',
  returnStock: 'Return the deducted amount to the original batch',
  returnStockHint:
    'Clear this if the medicine is gone, for example dropped or thrown away.',

  // Start an episode
  episodeTitle: 'Start a health episode',
  startEpisode: 'Start episode',
  episodeName: 'Episode name',
  episodeNamePlaceholder: 'e.g. Feeling under the weather',
  symptomPlaceholder: 'What are you experiencing?',
  severity: 'Severity',
  startedAt: 'Started (local time)',
  symptomLimit:
    'Symptoms are your observations. They are not a confirmed diagnosis.',

  // Record an observation
  recordObservation: 'Record observation',
  observedAt: 'Observed (local time)',
  progressNotes: 'Progress or notes (optional)',

  // Record a consultation
  consultationTitle: 'Record a consultation',
  consultationAt: 'Consultation (local time)',
  consultationNotes: 'Consultation and treatment notes',
  diagnosis: 'Diagnosis (optional)',
  diagnosisSource: 'Diagnosis source',
  userReported: 'User reported',
  clinicianConfirmed: 'Clinician confirmed',

  // Mark an episode as recovered
  recoveryAt: 'Recovery (local time)',
  recoveryLimit:
    'Symptoms and dose records stay in your history. Medication plans stay as recorded; recovery does not change treatment instructions.',

  // Add or edit a medicine
  editMedicine: 'Edit medicine',
  saveMedicine: 'Save medicine',
  addToCabinet: 'Add to cabinet',
  assistantIntro:
    'Prefer not to type? Send a photo of the package to ChatGPT or Claude connected to MedKit. The assistant reads it, shows you a summary, and saves it to your connected cabinet once you confirm in the chat. You can undo it in Connections.',
  assistantLink: 'Set up an AI assistant →',
  medicineName: 'Medicine name',
  medicineNamePlaceholder: 'Name on the package',
  genericName: 'Generic or Chinese name (optional)',
  genericNamePlaceholder: '通用名 / 中文名',
  form: 'Form',
  formFor_tablet: 'Tablet',
  formFor_capsule: 'Capsule',
  formFor_mL: 'Liquid',
  formFor_sachet: 'Granules',
  formFor_puff: 'Spray',
  formFor_drop: 'Drops',
  formFor_application: 'For external use',
  formPlaceholder: 'Tablet, liquid, cream…',
  stockUnit: 'Stock and dose unit',
  activeIngredients: 'Active ingredients',
  ingredientNumber: 'Ingredient {number}',
  ingredientPlaceholder: 'Copy from the label',
  strengthNumber: 'Strength {number}',
  strengthUnknown: 'Unknown',
  strengthUnitNumber: 'Strength unit {number}',
  strengthUnit_mg: 'mg',
  strengthUnit_mcg: 'mcg',
  strengthUnit_g: 'g',
  strengthUnit_IU: 'IU',
  'strengthUnit_%': '%',
  perUnit: 'Per {unit}',
  removeIngredient: 'Remove ingredient {number}',
  addIngredient: 'Add ingredient',
  labelChecked: 'I checked the ingredients and strength against the package',
  labelCheckedHint:
    'This records your label check, not a clinical verification.',
  locationOptional: 'Storage location (optional)',
  locationPlaceholder: 'Bedroom drawer',
  fewerDetails: 'Fewer details',
  moreDetails: 'More details',
  otherNames: 'Other names (comma-separated)',
  classification: 'Classification',
  classificationUnknown: 'Not verified',
  classificationOtc: 'OTC',
  classificationPrescription: 'Prescription',
  classificationSource: 'Classification source',
  classificationSourcePlaceholder: 'Verified source or pharmacist confirmation',

  // Add or edit a batch
  editBatchTitle: 'Edit batch details',
  addBatchTitle: 'Add a batch',
  saveBatch: 'Save batch',
  addBatch: 'Add batch',
  acquiredOnOptional: 'Acquisition date (optional)',
  location: 'Storage location',
  lowStockIn: 'Low-stock threshold ({unit})',

  // Add a plan
  planTitle: 'Add medication plan',
  savePlan: 'Save plan',
  plannedAmountIn: 'Planned amount ({unit})',
  instructions: 'Instructions',
  instructionsPlaceholder: 'Copy your label or clinician’s instructions',
  planType: 'Plan type',
  choosePlanType: 'Choose as needed or scheduled.',
  timeNumber: 'Time {number}',
  addTime: 'Add another time',
  removeTime: 'Remove time {number}',
  timesHint:
    'Times are recorded in your device’s local time. Notifications are not enabled.',
  startDate: 'Start date',
  endDateOptional: 'End date (optional)',
  instructionSource: 'Instruction source',
  userEntered: 'User entered',
  clinicianProvided: 'Clinician provided',
  planLimit:
    'Saving a plan does not record a dose or change stock. MedKit does not verify these instructions.',
  planExists:
    'This medicine already has a plan: {plan}. To adjust it, use Change plan on the Plans page.',

  // Change a plan
  changePlanTitle: 'Change plan',
  changeFrom: 'Change starts on',
  changeFromHint: 'Today or later. Earlier days keep the plan they had.',
  currentPlan: 'Now: {plan}',
  reviewChange: 'Review changes',
  reviewChangeTitle: 'Check the change',
  saveChange: 'Save change',
  changeSaved: 'Plan change saved: {medicine}, from {date}',
  appliesFrom: 'From {date}',
  appliesToday: 'From today, {date}',
  side_before: 'Before',
  side_after: 'After',
  unchanged: 'Unchanged',
  instructionsUnchanged:
    'The instructions stay the same: “{instructions}”. Check that they still match the plan.',
  replacesChange: 'This replaces the change planned from {date}: {plan}.',
  staysPaused: 'The plan stays paused.',
  changeLimit:
    'The plan before {date} and all dose records stay as they are. This records a decision already made. MedKit does not verify these instructions.',
  planSame: 'The plan has not changed. Edit it, then review.',
  planThatDay: 'Plan on that day: {plan}',

  // Export the consultation summary
  exportSummary: 'Export',
  summaryLanguage: 'Summary language',
  summaryOwnWords: 'Medicine names and notes stay exactly as you entered them.',

  // Safety context
  profileTitle: 'Personal safety context',
  saveProfile: 'Save context',
  allergiesUnknown: 'Not recorded / uncertain',
  allergiesNoneKnown: 'No known allergies (user reported)',
  allergiesRecorded: 'Record known allergies',
  knownAllergies: 'Known allergies (comma-separated)',
  otherContext: 'Other safety context (optional)',
  otherContextHint:
    'Relevant conditions, pregnancy or breastfeeding, age concerns, and other medicines or supplements.',
  profileLimit:
    'Your context is included in consultation exports. MedKit does not perform comprehensive allergy or interaction screening.',
} as const;
