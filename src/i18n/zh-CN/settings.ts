import type { English } from '../catalog';

type Messages = Record<keyof English['settings'], string>;

export const settings: Messages = {
  title: '设置',
  description: '记录始终由你掌握。',
  exported: '文件已导出。请妥善保管副本，注意隐私。',
  safetyContext: '过敏与健康情况',
  editContext: '编辑信息',
  riskNotRecorded: '其他健康情况未记录。',
  languageAndAppearance: '语言与外观',
  language: '语言',
  theme: '主题',
  followDevice: '跟随系统',
  themeLight: '浅色',
  themeDark: '深色',
  preferenceFailed: '偏好设置没有保存，请重试。',
  records: '我的记录',
  storageConnected:
    '记录保存在你的在线空间，本机也有一份下载的副本。修改记录需要联网。本机原有的本地记录不受影响。MedKit 不加密数据库，请为设备设置锁屏，并使用你自己专用的浏览器个人资料。',
  storageLocal:
    '记录保存在本机，不需要账号，也不需要云同步。MedKit 不加密数据库，请为设备设置锁屏，并使用你自己专用的浏览器个人资料。',
  storageLimits:
    '清理存储空间时，浏览器数据可能会一起删掉。导出文件含有敏感信息，请妥善保管，只分享给你信任的人。',
  exportAll: '导出全部记录',
  aiAccess: 'AI 与外部应用',
  aiAccessConnected: '在“连接”中管理已授权的应用，查看它们提出的更改。',
  aiAccessLocal:
    '连接 MedKit 在线空间后，可以与已授权的 AI 应用共享记录。本地的记录自查可以离线使用。',
  manageConnections: '管理连接 →',
  useWithAssistant: '在 AI 助手中使用 MedKit →',
  sharedCopies:
    '分享导出文件后，对方就有了一份副本。在这里删除记录，不会删除你以前分享出去的副本。',
  sampleCabinet: '示例药箱',
  sampleDetail: '在单独的空间里看看虚构的示例，你自己的记录不受影响。',
  returnToRecords: '返回我的记录',
  deleteConnected: '删除在线记录',
  deleteLocal: '删除本地记录',
  deleteConnectedDetail:
    '删除这个在线空间里的所有记录和待确认的更改，并撤销所有 AI 应用的授权。其他已下载或导出的副本会保留，你单独的本地记录不变。想保留的内容，请先导出。',
  deleteLocalDetail:
    '从本机删除所有药品、计划、用药记录、病程、过敏与健康情况和操作日志。想保留的内容，请先导出。',
  deleteAll: '删除我的全部记录',
  deleteConnectedQuestion: '删除在线记录？',
  deleteLocalQuestion: '删除全部本地记录？',
  deletePermanently: '永久删除',
  deleteWarning: '删除后无法找回。你导出的文件和其他设备上的副本不受影响。',
  deleteWord: '删除',
  typeDeleteLabel: '输入“{word}”以确认',
  typeDelete: '请输入“{word}”以确认。',
  deletedConnected: '在线记录已删除，AI 授权已撤销。',
  deletedLocal: '你的本地记录已删除。',

  // Invitations
  inviteTitle: '邀请他人',
  inviteDetail:
    '邀请 GitHub 用户创建自己的私密 MedKit 空间。邀请不会共享你的药箱，也不会让对方有权管理邀请。',
  inviteUsername: 'GitHub 用户名',
  inviteFind: '查找 GitHub 用户',
  inviteProfile: '确认 GitHub 主页：{login} ↗',
  inviteUser: '邀请 {login}',
  invited:
    '邀请已生效。请把这个 MedKit 网站告诉对方，让对方用自己的 GitHub 账号登录。MedKit 不会自动通知对方。',
  inviteNone: '还没有邀请。',
  member_invited: '等待首次登录',
  member_active: '已加入',
  member_revoked: '授权已撤销',
  revokeUser: '撤销 {login} 的授权',
  inviteLimits:
    '你可以在这里管理访问权限，但不能通过这个界面打开别人的健康记录。底层数据库仍由网站的运营者掌控。重新邀请已撤销授权的人，对方会回到原来的空间。',
  revokeQuestion: '撤销 {login} 的授权？',
  revokeDetail:
    '撤销后，对方无法登录，已有的浏览器登录和 AI 授权会终止，待确认的更改会全部拒绝。对方在服务器上的记录会保留。以前下载或分享出去的副本，MedKit 无法控制。',
  revoked: '授权已撤销。对方已有的浏览器登录和 AI 连接都已终止。',
  tryAgain: '请重试。',
};
