import type { English } from '../catalog';

type Messages = Record<keyof English['plans'], string>;

export const plans: Messages = {
  title: '用药计划',
  description: '这里只放用药说明，实际用药另外记录。',
  add: '添加计划',
  endPassed: '已过结束日期',
  startsLater: '尚未开始',
  status_active: '进行中',
  status_paused: '已暂停',
  status_completed: '计划已完成',
  status_discontinued: '计划已停用',
  dates: '{start} 至 {end}',
  noEndDate: '未设结束日期',
  source_clinician: '医生提供',
  source_user: '本人填写',
  recordDose: '记录用药',
  pause: '暂停',
  resume: '继续',
  complete: '完成计划',
  discontinue: '停用计划',
  empty: '还没有用药计划',
  emptyDetail:
    '可以记录医生提供的计划，也可以记录自己的计划。MedKit 绝不会把计划时间当成已用药。',
  needsMedicine: '先在药箱里添加药品，再到这里记录用药说明。',
  createFirst: '添加第一个计划',
  openCabinet: '打开药箱',
  updateStatus: '更新计划状态',
  confirmStatus: '确认',
  mark_active: '把“{medicine}”的计划标记为进行中。',
  mark_paused: '把“{medicine}”的计划标记为已暂停。',
  mark_completed: '把“{medicine}”的整个计划标记为已完成。',
  mark_discontinued: '把“{medicine}”的整个计划标记为已停用。',
  statusLimit:
    '这里只记录已经做出的决定，不是开始、停止或更改用药的建议。请遵循医生的指示。',
};
