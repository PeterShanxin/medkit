import type { English } from '../catalog';

type Messages = Record<keyof English['consent'], string>;

export const consent: Messages = {
  pageTitle: '连接到 MedKit',
  heading: '连接 {client}',
  introduction:
    '这个应用会收到以下权限范围内的记录。它的服务商可能会处理并保留收到的信息。',
  'scope_cabinet:read': '药品和库存',
  'scope_medication:read': '用药计划和实际用药',
  'scope_history:read': '症状、病程和就诊',
  'scope_safety:read': '过敏与健康情况',
  signInFirst: '请先登录，再查看这些权限。你的本地记录会单独保留。',
  accessKey: 'MedKit 访问密钥',
  allowWrite: '允许添加和更正记录',
  allowWriteDetail:
    '你在 AI 助手的对话中确认后，新药品、新批次、实际用药和库存调整会直接保存。每一条都会出现在 MedKit 的“连接”里，你可以在那里撤销，也可以关闭直接保存。记录症状、标记已恢复和更正用药记录，仍然需要你在 MedKit 中确认。',
  duration:
    '只要 AI 助手还在使用，授权就一直有效；连续 90 天不用就会失效。你可以随时在“连接”中撤销授权。',
  connect: '连接',
  deny: '拒绝',
  failedTitle: '连接没有完成',
};
