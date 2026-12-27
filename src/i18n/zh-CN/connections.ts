import type { English } from '../catalog';

type Messages = Record<keyof English['connections'], string>;

export const connections: Messages = {
  title: '连接',
  useWithApps: '在 ChatGPT、Claude 等应用中使用 MedKit →',
  signInFailed:
    'GitHub 登录没有完成。请用受邀加入这个 MedKit 网站的 GitHub 账号重试，或使用备用访问密钥。',
  refreshFailed: '没能刷新连接信息。',
  actionFailed: '操作没有完成。',

  // Signing in
  space: '我的在线空间',
  checking: '正在检查能否连接…',
  openHosted: '要连接，请打开你的 MedKit 在线网址。这里的记录只保存在本机。',
  leaveSample: '请先在“设置”中返回自己的记录，再连接。',
  signInDetail:
    '登录后，MedKit 和已授权的 AI 应用使用同一份记录。在线记录保存在这台服务器上，修改记录需要联网。',
  otherDevice:
    '你可以在另一台设备上打开同一个在线空间。用 GitHub 登录时，本机的本地记录会单独保留。',
  backupKey: '也可以在下面输入备用访问密钥。',
  localRecords: '本地记录',
  keepSeparate: '单独保留',
  upload: '上传到空的在线空间',
  uploadDetail:
    '连接时会上传你的本地药品、用药记录、历史记录、过敏与健康情况，本机的记录仍会保留。如果在线空间里已经有记录，就不能上传。',
  noUploadDetail: '连接后会打开服务器上的记录，不会上传或合并本机已有的记录。',
  connect: '连接',

  // Changes waiting for review
  pendingTitle: '待确认的更改',
  pendingDetail:
    'AI 助手提交的更改会在这里等你确认。保存前，请仔细检查每一项。你确认之前，什么都不会记录。',
  noPending: '没有待确认的更改。',
  timeInZone: '{time}（{zone}）',
  expires: '{time} 失效',
  reviewChange: '查看更改',
  status_pending: '待确认',
  status_applied: '已保存',
  status_rejected: '已拒绝',
  status_expired: '已失效',
  status_stale: '需要重新确认',
  status_undone: '已撤销',
  confirmSave: '确认并保存',
  confirmNotice: '只确认实际发生过的事。请检查药品、用量和时间。',
  requestFrom: '来自 {client} 的请求',
  reject: '拒绝请求',
  changeSaved: '你确认的更改已保存。',
  requestRejected: '请求已拒绝，健康记录没有任何变动。',

  // Changes saved from a chat
  savedTitle: 'AI 助手保存的记录',
  savedDetail:
    '这里是你在对话中确认后，由 AI 助手直接保存的内容：新药品、新批次、实际用药和库存调整。撤销后，历史中仍会留有记录：药品会归档，批次会标为已丢弃，用药记录会标为已作废，库存会调回原来的数量。',
  whenAdding: 'AI 助手添加记录时',
  saveDirectly: '在对话中确认后直接保存',
  waitForReview: '先在这里确认再保存',
  nothingSaved: '还没有保存任何内容。',
  details: '详情',
  hideDetails: '收起详情',
  undo: '撤销',
  undone: '已撤销：{title}。',
  showAll: '显示全部 {count} 条',

  // Clients and this device
  clientsTitle: '已授权的应用',
  noClients:
    '还没有连接任何应用。请在你的 AI 应用中添加这台服务器的 /mcp 地址，再授权访问。',
  canRead: '可以读取你允许的记录',
  canWrite: '可以读取你允许的记录，也可以添加或更正记录',
  endsUnused: '如果一直不用，{date}失效',
  scopeCabinet: '药箱',
  scopeMedication: '用药',
  scopeHistory: '历史',
  scopeSafety: '过敏与健康情况',
  scopeWrite: '更改请求',
  accessRevoked: '授权已撤销。这个应用之前读取的内容，仍会留在它那里。',
  thisDevice: '本机',
  reconnect: '重新连接',
  signOutDetail:
    '退出登录会删除本机下载的副本。你也可以选择删除本地记录。服务器上的记录和 AI 连接会保留。',
  signOut: '退出登录',
  deleteLocal: '同时删除这台设备上的本地记录',
  deleteWarning: '删除后无法恢复。',
  localDeleteAfterSignOut: '已退出登录。本地记录仍保存在本机。',
  reconnectTitle: '重新连接在线空间',
  signIn: '登录',
};
