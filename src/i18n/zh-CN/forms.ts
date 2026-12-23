import type { English } from '../catalog';

type Messages = Record<keyof English['forms'], string>;

export const forms: Messages = {
  // Shared by several forms
  medicine: '药品',
  unitFallback: '单位',
  quantityIn: '数量（{unit}）',
  expiryDateOptional: '有效期至（选填）',
  relatedEpisode: '相关病程',
  noEpisode: '不关联病程',
  symptom: '症状',
  notes: '备注',
  notesOptional: '备注（选填）',

  // Record a dose
  submit_taken: '确认已用药',
  submit_skipped: '记录为已跳过',
  submit_missed: '记录为漏用',
  amountIn: '用量（{unit}）',
  amountPlaceholder: '实际用了多少',
  doseOutcome: '用药情况',
  doseAt: '时间（本地时间）',
  inventoryBatch: '库存批次',
  noBatch: '不选批次，库存不变',
  unspecifiedLocation: '未记录存放位置',
  expiresOn: '有效期至 {date}',
  expiryUnknown: '未记录有效期',
  expiredBatchNotice:
    '按填写的时间，这个批次当时已过期。这里只记录已经发生的用药，不代表建议使用。',
  deductStock: '从所选批次扣减这次用量',
  resolvedEpisode: '{title}（已恢复）',
  doseNotes: '备注、效果或副作用（选填）',
  takenLimit: '只确认你实际用过的药。计划本身不会产生用药记录。',
  notTakenLimit: '这里只记录已跳过或漏用，库存不会变化。',

  // Correct a dose
  correctDoseTitle: '更正用药记录',
  voidRecord: '作废这条记录',
  correctionNotice:
    '原记录会保留，并标为已作废。如有需要，之后再记录正确的用药情况。',
  correctionReason: '更正原因',
  returnStock: '把扣减的数量退回原批次',
  returnStockHint: '只在药品没有用掉时选择。',

  // Start an episode
  episodeTitle: '新建病程',
  startEpisode: '新建病程',
  episodeName: '病程名称',
  episodeNamePlaceholder: '例如：这几天不太舒服',
  symptomPlaceholder: '哪里不舒服？',
  severity: '严重程度',
  startedAt: '开始时间（本地时间）',
  symptomLimit: '症状是你自己的描述，不是确诊结果。',

  // Record an observation
  recordObservation: '记录症状',
  observedAt: '症状时间（本地时间）',
  progressNotes: '进展或备注（选填）',

  // Record a consultation
  consultationTitle: '记录就诊',
  consultationAt: '就诊时间（本地时间）',
  consultationNotes: '就诊和治疗记录',
  diagnosis: '诊断（选填）',
  diagnosisSource: '诊断来源',
  userReported: '本人自述',
  clinicianConfirmed: '医生确认',

  // Mark an episode as recovered
  recoveryAt: '恢复时间（本地时间）',
  recoveryLimit:
    '症状和用药记录会保留在历史中。用药计划保持原样，不会因为标记已恢复而改变。',

  // Add or edit a medicine
  editMedicine: '编辑药品',
  saveMedicine: '保存药品',
  addToCabinet: '加入药箱',
  assistantIntro:
    '不想打字？把药盒照片发给已连接 MedKit 的 ChatGPT 或 Claude。AI 助手会读取照片，给你看一份摘要，等你在对话中确认后，再存入在线空间的药箱。你可以在“连接”中撤销。',
  assistantLink: '连接 AI 助手 →',
  medicineName: '药品名称',
  medicineNamePlaceholder: '药盒上的名称',
  genericName: '通用名或英文名（选填）',
  genericNamePlaceholder: '例如：布洛芬 / Ibuprofen',
  form: '剂型',
  formDefault: '片剂',
  formPlaceholder: '片剂、口服液、乳膏…',
  stockUnit: '计量单位',
  activeIngredients: '有效成分',
  ingredientNumber: '成分 {number}',
  ingredientPlaceholder: '照标签填写',
  strengthNumber: '含量 {number}',
  strengthUnknown: '不清楚可留空',
  strengthUnitNumber: '含量单位 {number}',
  strengthUnit_mg: 'mg（毫克）',
  strengthUnit_mcg: 'mcg（微克）',
  strengthUnit_g: 'g（克）',
  strengthUnit_IU: 'IU（国际单位）',
  'strengthUnit_%': '%',
  perUnit: '含量对应的数量（{unit}）',
  removeIngredient: '移除成分 {number}',
  addIngredient: '添加成分',
  labelChecked: '我已对照药盒核对成分和含量',
  labelCheckedHint: '这里只记录你核对过标签，不等于临床核实。',
  locationOptional: '存放位置（选填）',
  locationPlaceholder: '卧室抽屉',
  fewerDetails: '收起',
  moreDetails: '填写更多信息',
  otherNames: '其他名称（用逗号或顿号分隔）',
  classification: '药品类别',
  classificationUnknown: '未核对',
  classificationOtc: '非处方药',
  classificationPrescription: '处方药',
  classificationSource: '类别依据',
  classificationSourcePlaceholder: '已核实的来源，或药剂师确认',

  // Add or edit a batch
  editBatchTitle: '编辑批次信息',
  addBatchTitle: '添加批次',
  saveBatch: '保存批次',
  addBatch: '添加批次',
  acquiredOnOptional: '取得日期（选填）',
  location: '存放位置',
  lowStockIn: '低库存提醒线（{unit}）',

  // Add a plan
  planTitle: '添加用药计划',
  savePlan: '保存计划',
  plannedAmountIn: '计划用量（{unit}）',
  instructions: '用药说明',
  instructionsPlaceholder: '照标签或医生的说明填写',
  planType: '计划类型',
  times: '计划时间（24 小时制，用逗号或顿号分隔）',
  timesPlaceholder: '08:00，20:00',
  timesHint: '时间按设备的本地时间记录。MedKit 不会到点提醒你用药。',
  startDate: '开始日期',
  endDateOptional: '结束日期（选填）',
  instructionSource: '说明来源',
  userEntered: '本人填写',
  clinicianProvided: '医生提供',
  planLimit: '保存计划不会记录用药，也不会改变库存。MedKit 不会核实这些说明。',

  // Export the consultation summary
  exportSummary: '导出',
  summaryLanguage: '摘要语言',
  summaryOwnWords: '药名和备注会保留你填写的原文。',

  // Safety context
  profileTitle: '过敏与健康情况',
  saveProfile: '保存信息',
  allergiesUnknown: '未记录或不确定',
  allergiesNoneKnown: '没有已知过敏（本人自述）',
  allergiesRecorded: '有已知过敏',
  knownAllergies: '已知过敏（用逗号或顿号分隔）',
  otherContext: '其他健康情况（选填）',
  otherContextHint: '相关疾病、怀孕或哺乳、年龄，以及其他药品或补充剂。',
  profileLimit:
    '导出的就诊摘要会包含这些信息。MedKit 不会全面筛查过敏或药物相互作用。',
};
