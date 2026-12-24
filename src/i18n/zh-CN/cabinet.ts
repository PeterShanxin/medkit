import type { English } from '../catalog';

type Messages = Record<keyof English['cabinet'], string>;

export const cabinet: Messages = {
  title: '药箱',
  count: '{medicines} 种药品 · {batches} 个批次',
  search: '搜索药品',
  searchPlaceholder: '搜索名称或成分',
  all: '全部',
  available: '有效期内',
  open: '打开“{medicine}”',
  strength: '{amount} {unit} / {per}',
  ingredientCount: '{count} 种成分',
  expiredStock: '有过期库存',
  partExpired: '其中 {amount} 已过期',
  expiresOn: '有效期至 {date}',
  checkExpiry: '需核对有效期',
  outOfStock: '已无库存',
  noMatches: '没有找到相符的药品',
  noMatchesDetail: '换个名称、成分或筛选条件试试。',
  empty: '给家里的药安个家',
  emptyDetail: '添加一盒药，它的成分、数量和有效期随时都能查到。',
};
