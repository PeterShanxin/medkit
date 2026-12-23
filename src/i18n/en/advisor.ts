export const advisor = {
  // Findings from the recorded facts
  sharedIngredient: 'Shared ingredient: {ingredient}',
  sharedIngredientDetail:
    '{medicines} list the same ingredient. Ownership does not mean these were taken together. Check with a pharmacist before combining medicines.',
  and: ' and ',
  stockFinding: '{medicine}: {detail}',
  expiredDetail:
    'Keep expired stock separate. Ask a pharmacist about disposal or replacement.',
  batchDetail: 'Check the package and update this batch.',
  checkMedicine: 'Check {medicine}',
  checkMedicineDetail:
    'The ingredients or strength have not been checked against the package. No dose or suitability assessment is available.',
  allergiesMissing: 'Allergy history is missing',
  allergiesMissingDetail:
    'Add your known allergies, or explicitly record that none are known.',
  allergiesReview: 'Allergies need professional review',
  allergiesReviewDetail:
    'Your recorded allergies are included in the consultation summary. This app cannot rule out an allergic reaction.',
  contextMissing: 'Personal safety context is missing',
  contextMissingDetail:
    'Relevant conditions, pregnancy or breastfeeding, age concerns, and other medicines may change what is suitable.',
  reviewPlan: 'Review the plan for {medicine}',
  reviewPlanDetail:
    'The recorded ingredients or strength changed after this plan was created. Its instructions may refer to a different formulation.',
  recentOverlap: 'Recorded within 24 hours: {ingredient}',
  recentOverlapDetail:
    'Different medicines with this ingredient have recorded doses in the last 24 hours. This is a record review window, not a safe dosing interval or overdose assessment. Review the amounts and times with a pharmacist.',
  urgentHeadline: 'Seek urgent medical help now.',
  headline: 'Your records are ready to review.',
  limitSuitable:
    'MedKit cannot determine which medicine is suitable for your symptoms.',
  limitScreening:
    'Interaction, contraindication, and dosage screening are not available.',
  limitFindings:
    'No findings does not mean a medicine is safe. Records and ingredient matching may be incomplete.',

  // The page
  title: 'A clearer perspective',
  description: 'A local review of your records. No data is sent to AI.',
  before: 'Before considering a medicine',
  question: 'Question for your pharmacist (optional)',
  questionExample:
    'e.g. Which medicines in my cabinet should I discuss with a pharmacist?',
  questionHint:
    'Included in your consultation export. Not interpreted or saved.',
  urgent: 'I have severe symptoms that may need urgent care',
  urgentHint:
    'For example, severe breathing difficulty, chest pain, or collapse.',
  urgentNotice:
    'Seek urgent medical help now. In Singapore, call 995 for a medical emergency. Do not wait for this record review.',
  review: 'Review my records',
  notDetermined:
    'MedKit cannot determine which medicine is suitable. There is no validated medicine reference database connected. Take the findings and your recent doses to a pharmacist or clinician.',
  counts:
    '{plans} active plans · {doses} confirmed dose records in the last 7 days · {episodes} active episodes',
  toReview: 'Things to review',
  findingCount: '{number} findings',
  noFindings:
    'No issues were found by the available record checks. This does not establish that a medicine or combination is safe.',
  prepare: 'Prepare for a conversation',
  prepareDetail:
    'Bring a summary of your active plans, actual recent doses, allergies, and health episodes. Your clinician can review what the app cannot.',
  exportSummary: 'Export consultation summary',
  exportFailed: 'The summary could not be exported. Please try again.',
  updateContext: 'Update safety context',
  healthHub: 'HealthHub medicine information',
  healthHubFailed: 'The reference could not open. Check your connection.',
} as const;
