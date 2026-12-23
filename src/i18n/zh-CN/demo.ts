import type { English } from '../catalog';

type Messages = Record<keyof English['demo'], string>;

export const demo: Messages = {
  paracetamol: '对乙酰氨基酚',
  paracetamolGeneric: 'Paracetamol',
  paracetamolIngredient: '对乙酰氨基酚',
  cetirizine: '西替利嗪',
  cetirizineGeneric: 'Cetirizine',
  cetirizineIngredient: '西替利嗪',
  saline: '生理盐水鼻喷剂',
  salineGeneric: 'Sodium chloride',
  salineIngredient: '氯化钠',
  ibuprofen: '布洛芬',
  ibuprofenGeneric: 'Ibuprofen',
  ibuprofenIngredient: '布洛芬',
  tablet: '片剂',
  nasalSpray: '鼻喷剂',
  medicineNotes: '虚构的示例，不是用药说明。',
  bedroomDrawer: '卧室抽屉',
  travelPouch: '旅行小包',
  bathroomShelf: '浴室架子',
  oldEpisode: '春天头痛',
  oldEpisodeNotes: '虚构的过往病程。',
  headache: '头痛',
  episode: '这几天不太舒服',
  episodeNotes: '在家休息。症状由本人自述，没有确诊。',
  soreThroat: '喉咙痛',
  better: '今天感觉好一点了。',
  instructions: '仅为示例计划。请按你自己的药品标签或医生的说明用药。',
  doseNotes: '虚构的用药记录。',
};
