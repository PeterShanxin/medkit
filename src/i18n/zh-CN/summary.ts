import type { English } from '../catalog';

type Messages = Record<keyof English['summary'], string>;

export const summary: Messages = {
  title: 'MedKit 就诊摘要',
  sampleTitle: 'MedKit 就诊摘要（虚构的示例数据）',
  prepared: '生成时间：{time}',
  allergies: '过敏：{allergies}',
  context: '其他健康情况：{context}',
  plans: '进行中的计划（只是用药说明，不代表已经用药）',
  source_user: '本人填写',
  source_clinician: '医生提供',
  doses: '最近 7 天的用药记录',
  voided: '已作废',
  none: '未记录。',
  episodes: '病程',
  recovered: '{date} 已恢复',
  active: '进行中',
  consultation: '就诊：{notes}',
  limits: '以上记录由本人维护。没写到的不代表没有风险，请和医生一起查看。',
  question: '想问药剂师的问题',
};
