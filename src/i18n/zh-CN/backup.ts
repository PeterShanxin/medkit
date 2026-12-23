import type { English } from '../catalog';

type Messages = Record<keyof English['backup'], string>;

export const backup: Messages = {
  title: '备份',
  detail:
    '清理浏览器数据或丢失设备，记录就没有了。有备份文件，就能把记录找回来。',
  detailConnected: '备份文件是你自己保存的一份副本，不在在线空间里。',
  notEncrypted:
    '备份文件没有加密，打开文件的人能看到你的全部记录，请妥善保管。',
  lastExport: '上次导出：{date}',
  neverExported: '这些记录还没有导出过。',
  exportAll: '导出全部记录',
  restore: '从备份恢复',
  matches: '这份备份和现有记录一样，不需要恢复。',
  restored: '现在的记录来自 {date} 导出的备份。',
  undone: '已撤销恢复，之前的记录回来了。',
  undoDetail: '你在 {date} 恢复过备份。{until} 之前可以撤销，回到之前的记录。',
  undo: '撤销恢复',

  // What a restore or an undo changes
  from: '导出时间：{time}',
  now: '现在',
  after: '之后',
  kind_medicines: '药品',
  kind_batches: '批次',
  kind_regimens: '计划',
  kind_doses: '用药记录',
  kind_episodes: '病程',
  kind_observations: '症状记录',
  kind_consultations: '就诊',
  change_added: '新增 {count}',
  change_changed: '有变化 {count}',
  change_removed: '移除 {count}',
  safety_added: '新增',
  safety_replaced: '有变化',
  safety_removed: '有内容会移除',
  removedNotice: '本机有些记录不在这份备份里，恢复后会移除。',
  removedMedicines: '会移除的药品：{names}',
  replaceDetail:
    '备份会替换本机的全部记录，不会合并。替换之前，MedKit 会先把现有记录导出成文件。恢复后 {days} 天内也可以撤销。',
  fillDetail: '本机还没有记录。恢复后 {days} 天内可以撤销。',
  spaceDetail:
    '这个在线空间还是空的，只能恢复一次备份，而且不能撤销。请确认文件没有选错。',
  undoEnds:
    '上次恢复之后，你又改动过记录。继续的话，以后可以撤销回现在的记录，但回不到上次恢复之前了。',
  replace: '替换我的记录',
  fill: '恢复记录',
  undoQuestion: '撤销恢复？',
  undoReplaces: '{date} 恢复之前的记录，会替换现在的记录。',
  undoRemovedNotice: '现在有些记录是恢复之后才有的，撤销后会移除。',
  undoChanged:
    '恢复之后你改动过记录，撤销会去掉这些改动。撤销之前，MedKit 会先把现有记录导出成文件。',
};
