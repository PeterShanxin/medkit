import type { English } from '../catalog';

type Messages = Record<keyof English['shell'], string>;

export const shell: Messages = {
  today: '今天',
  cabinet: '药箱',
  plans: '计划',
  history: '历史',
  advisor: '自查',
  motto: '好好照顾自己',
  mottoDetail: '你的记录，由你做主',
  connectedSpace: '在线空间',
  onThisDevice: '保存在本机',
  sampleBanner: '示例数据，和你的记录分开存放',
  exitDemo: '退出示例',
  signInAgain: '重新登录',
  refreshRecords: '刷新记录',
  connectionsLink: '连接与待确认的更改 →',
  footer: '记清楚，心里踏实。',
  privacy: '数据与隐私',
  closeDialog: '关闭对话框',
  signOutConnected: '退出在线空间',
  openingRecords: '正在打开你的记录…',
  notFound: '找不到这个页面',
  notFoundDetail: '你的记录都还在。',
  backToToday: '返回“今天”',
};
