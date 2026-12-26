import type { English } from '../catalog';

type Messages = Record<keyof English['records'], string>;

export const records: Messages = {
  episodeStarted: '病程开始',
  markedRecovered: '标记为已恢复',
  consultation: '就诊',
  severity_mild: '轻度',
  severity_moderate: '中度',
  severity_severe: '重度',
  outcome_taken: '已用药',
  outcome_skipped: '已跳过',
  outcome_missed: '漏用',
  'diagnosis_user-reported': '{diagnosis}（本人自述）',
  'diagnosis_clinician-confirmed': '{diagnosis}（医生确认）',
  corrected: '已作废',
  correctionTitle: '更正：{medicine}',
  stockReturned: '库存已退回',
  stockUnchanged: '库存未变',
  planRecorded: '已记录计划',
  planFinished_completed: '计划已完成',
  planFinished_discontinued: '计划已停用',
  planChanged: '计划从 {date}起更改',
  planChangeCancelled: '这次更改已取消',
  planChangeReplaced: '已由后来的更改取代',
  plannedChange:
    '计划 {plan} 已记录一次更改，从 {date} 起：{amount}，{times}。',
  expiredOn: '有效期至 {date}，已过期',
  expiryNotRecorded: '未记录有效期',
  remaining: '剩余 {quantity}',
  limitIncomplete: '记录可能不完整。',
  limitPlan: '有计划不代表已经用药。',
  limitSafety: '这些记录不能证明用药安全。',
};
