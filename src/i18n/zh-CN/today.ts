import type { English } from '../catalog';

type Messages = Record<keyof English['today'], string>;

export const today: Messages = {
  lookingAfterYou: '目前状况',
  noSymptoms: '还没有症状记录',
  viewActiveEpisodes: '查看全部 {count} 个进行中的病程',
  welcomeHeadline: '家里的药，\n都记在这里。',
  welcomeDetail: '从药箱里现有的药开始记。',
  calmHeadline: '身体有变化，\n随时记下来。',
  noActiveEpisodes: '目前没有进行中的病程记录。',
  addFirstMedicine: '添加第一种药品',
  startEpisode: '新建病程',
  yourCabinet: '我的药箱',
  openCabinet: '打开药箱',
  medicine: '种药品',
  medicines: '种药品',
  noAlerts: '已记录的批次中，没有有效期或库存提醒。',
  moreAlerts: '查看全部 {count} 条',
  installTitle: '添加到主屏幕',
  installNew:
    '点按“分享”，再选“添加到主屏幕”。Safari 可能清除七天未打开的网页记录。',
  installRead: '知道了',
  installRecords: 'Safari 可能清除七天未打开的网页记录。请在“设置”中导出记录。',
  emptyCabinet: '名称、成分、库存和有效期，需要时随时能查。',
  viewAll: '查看全部',
  record: '记录用药',
  plannedChange: '{date}起：{plan}',
  takenAt: '{time}（{amount}）',
  recordedToday: '今天已记录：{times}',
  noPlans: '没有进行中的计划',
  noPlansDetail: '这里放用药说明，实际用药另外记录。',
  addPlan: '添加计划',
  confirmedDosesOnly: '只有确认过的实际用药，才会计入你的用药历史。',
  recent: '最近记录',
  noHistory: '从这里开始记录',
  noHistoryDetail: '病程、症状记录和实际用药会汇成一条时间线。',
};
