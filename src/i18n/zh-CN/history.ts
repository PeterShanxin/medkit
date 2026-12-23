import type { English } from '../catalog';

type Messages = Record<keyof English['history'], string>;

export const history: Messages = {
  title: '历史记录',
  description: '症状、用药和就诊，按时间排在一起。',
  startEpisode: '新建病程',
  episodes: '病程',
  recovered: '已恢复',
  active: '进行中',
  dates: '{start}至{end}',
  ongoing: '{start}至今',
  consultation: '记录就诊',
  viewTimeline: '查看时间线',
  noEpisodes: '还没有病程',
  noEpisodesDetail:
    '出现症状时新建病程，有变化就添加症状记录，恢复后再标记为已恢复。',
  timeline: '时间线',
  allRecords: '全部记录',
  noRecords: '还没有记录',
  noRecordsDetail: '用药记录、症状、就诊和恢复情况都会显示在这里。',
  correctRecord: '更正记录',
};
