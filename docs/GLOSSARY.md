# Interface terms in English and Chinese

Use these terms in `src/i18n/zh-CN`. Agree on a new term here before you use it on a screen. The [writing guide](WRITING_GUIDE.md) applies to both languages.

## Rules that protect meaning

- A plan (计划) is an instruction. A dose (用药记录) is something that happened. Never use one word for both, and never let a plan read as if the medicine was taken.
- 未记录 means that nobody wrote it down. Never shorten it to 无 or 没有.
- 核对 means that a person compared the entry with the package. It is not a clinical check (临床核实). What the app does with the records is 检查, never 核对.
- Keep every qualification, unit, number and source that the English text has. Do not add advice.
- Never translate what a person typed: medicine names, notes, locations, symptoms.

## Terms

| English                         | 中文                   | Notes                                           |
| ------------------------------- | ---------------------- | ----------------------------------------------- |
| medicine                        | 药品                   | 药 is fine inside a sentence                    |
| cabinet                         | 药箱                   |                                                 |
| generic name                    | 通用名                 |                                                 |
| active ingredient               | 有效成分               | 成分 in short labels                            |
| strength                        | 含量                   | 500 mg/片, 250 mg/5 mL                          |
| form                            | 剂型                   | tablet form: 片剂                               |
| formulation                     | 成分与含量             | not 配方                                        |
| package, label                  | 药盒、标签             |                                                 |
| batch                           | 批次                   |                                                 |
| stock, on hand                  | 库存、现有库存         |                                                 |
| low stock, low-stock threshold  | 库存偏低、低库存提醒线 |                                                 |
| expiry date                     | 有效期至               | expired: 已过期                                 |
| quantity                        | 数量                   | what is in a package                            |
| amount                          | 用量                   | what a plan says or a person took               |
| medication plan, plan           | 用药计划、计划         |                                                 |
| change a plan, planned change   | 更改计划、已安排的更改 | 取消更改 cancels it; not 撤销, which is an undo |
| earlier version (of a plan)     | 以往版本               | what applied before a change                    |
| current plan (on the card)      | 当前计划               | with its date beside it                         |
| as needed, scheduled            | 按需、定时             |                                                 |
| dose (a recorded event)         | 用药记录               | not 剂量, which reads as an amount              |
| record a dose                   | 记录用药               |                                                 |
| actual dose, doses taken        | 实际用药               |                                                 |
| taken                           | 已用药                 | not 服用: sprays and creams are not swallowed   |
| skipped                         | 已跳过                 | the person chose not to                         |
| missed                          | 漏用                   | the person forgot                               |
| correct a dose, corrected       | 更正用药记录、已作废   | not 已更正, which reads as a valid entry        |
| pause, resume                   | 暂停、继续             | 恢复 is kept for recovery                       |
| complete, discontinue (a plan)  | 完成计划、停用         | 完成 alone reads as today's dose being done     |
| episode                         | 病程                   |                                                 |
| recovered                       | 已恢复                 | not 痊愈 or 治愈                                |
| symptom, observation            | 症状、症状记录         |                                                 |
| mild, moderate, severe          | 轻度、中度、重度       |                                                 |
| consultation                    | 就诊                   |                                                 |
| consultation summary            | 就诊摘要               |                                                 |
| medication card                 | 用药卡                 |                                                 |
| clinician, pharmacist           | 医生、药剂师           |                                                 |
| user reported, user entered     | 本人自述、本人填写     |                                                 |
| clinician confirmed, provided   | 医生确认、医生提供     |                                                 |
| unverified (label not checked)  | 未核对                 |                                                 |
| safety context                  | 过敏与健康情况         | without the allergies: 其他健康情况             |
| allergies                       | 过敏                   | none known: 没有已知过敏                        |
| OTC, prescription               | 非处方药、处方药       |                                                 |
| advisor (navigation)            | 自查                   | not 顾问: it checks records and gives no advice |
| things to review                | 需要留意               |                                                 |
| archive, restore                | 归档、取消归档         |                                                 |
| discard a batch                 | 丢弃批次               |                                                 |
| adjust stock                    | 调整库存               |                                                 |
| connected space                 | 在线空间               | on this device: 本机                            |
| connections                     | 连接                   |                                                 |
| AI assistant, client            | AI 助手、应用          |                                                 |
| pending, reject, undo           | 待确认、拒绝、撤销     |                                                 |
| revoke access                   | 撤销授权               |                                                 |
| host (of a MedKit website)      | 站点管理员             |                                                 |
| access key                      | 访问密钥               |                                                 |
| sample data                     | 示例数据               |                                                 |
| sachet, puff, drop, application | 袋、喷、滴、次         | tablet 片, capsule 粒, mL stays mL              |

## Style

- Write to 你, not 您. Keep buttons to two to six characters where the meaning allows it.
- Use Chinese punctuation in Chinese sentences, and a space between Chinese and Latin letters or numbers.
- Labels, buttons and headings have no full stop.
- Say AI, not LLM or 大模型.
- Rewrite a sentence when a word-for-word version sounds translated. Read it aloud once.
