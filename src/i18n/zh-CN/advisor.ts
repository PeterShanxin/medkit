import type { English } from '../catalog';

type Messages = Record<keyof English['advisor'], string>;

export const advisor: Messages = {
  // Findings from the recorded facts
  sharedIngredient: '含有相同成分：{ingredient}',
  sharedIngredientDetail:
    '按记录，{medicines}都含有这种成分。家里有这些药，不代表同时用过。如果想一起用，请先问药剂师。',
  and: '、',
  stockFinding: '{medicine}：{detail}',
  expiredDetail:
    '过期的药请和其他药分开放。怎么处理、要不要换新的，请问药剂师。',
  batchDetail: '请查看药盒，并更新这个批次。',
  checkMedicine: '核对药品：{medicine}',
  checkMedicineDetail:
    '成分或含量还没有和药盒核对过。MedKit 不评估用量，也不判断是否合适。',
  allergiesMissing: '还没有记录过敏情况',
  allergiesMissingDetail:
    '请填写已知的过敏；如果没有，也请选择“没有已知过敏（本人自述）”。',
  allergiesReview: '过敏情况需要专业人员判断',
  allergiesReviewDetail:
    '你记录的过敏会写进就诊摘要。这个应用无法排除过敏反应的可能。',
  contextMissing: '还没有填写其他健康情况',
  contextMissingDetail:
    '相关疾病、怀孕或哺乳、年龄，以及正在用的其他药，都可能影响哪些药合适。',
  reviewPlan: '请重新查看“{medicine}”的计划',
  reviewPlanDetail:
    '添加这个计划之后，药品记录的成分或含量改动过，计划里的说明可能还是针对原来的成分或含量。',
  recentOverlap: '过去 24 小时的用药记录中有相同成分：{ingredient}',
  recentOverlapDetail:
    '最近 24 小时的用药记录里，有不止一种药含有这种成分。24 小时只是查看记录的范围，不是安全的用药间隔，也不能判断是否过量。请和药剂师一起看看用量和时间。',
  urgentHeadline: '请立即寻求紧急医疗帮助',
  headline: '你的记录已整理好，可以查看了',
  limitSuitable: 'MedKit 无法判断哪种药适合你的症状。',
  limitScreening: '这里不能筛查药物相互作用、禁忌和用量。',
  limitFindings: '没有列出问题，不代表药品安全。记录和成分比对都可能不完整。',

  // The page
  title: '记录自查',
  description: '只在本机检查你的记录，不会把数据发给 AI。',
  before: '用药之前',
  question: '想问药剂师的问题（选填）',
  questionExample: '例如：我药箱里的哪些药，应该先问问药剂师？',
  questionHint: '会写进导出的就诊摘要。MedKit 不解读，也不保存。',
  urgent: '我有严重症状，可能需要紧急就医',
  urgentHint: '例如：严重呼吸困难、胸痛或晕倒。',
  urgentNotice:
    '请立即寻求紧急医疗帮助。在新加坡，遇到医疗紧急情况请拨打 995。不要等这里的检查结果。',
  review: '检查我的记录',
  notDetermined:
    'MedKit 无法判断哪种药合适，也没有连接经过验证的药品资料库。请带上这些检查结果和最近的用药记录，去问药剂师或医生。',
  counts:
    '{plans} 个进行中的计划 · 最近 7 天有 {doses} 条已确认的用药记录 · {episodes} 个进行中的病程',
  toReview: '需要留意',
  findingCount: '{number} 项',
  noFindings:
    '现有的记录检查没有发现问题。这不能说明某种药或某种搭配是安全的。',
  prepare: '为就诊做准备',
  prepareDetail:
    '摘要里有进行中的计划、最近的实际用药、过敏和病程。应用判断不了的，医生可以帮你看。',
  exportSummary: '导出就诊摘要',
  updateContext: '更新过敏与健康情况',
  healthHub: 'HealthHub 药品资料（英文）',
  healthHubFailed: '没能打开资料页面，请检查网络。',
};
