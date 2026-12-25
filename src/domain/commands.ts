import { z } from 'zod';
import { message, UserError, type ErrorKey } from '../i18n';
import {
  batchFields,
  consultationFields,
  doseFields,
  episodeFields,
  idSchema,
  medicineFields,
  notesSchema,
  observationFields,
  profileFields,
  quantitySchema,
  regimenFields,
  regimenStatusSchema,
  timestampSchema,
} from './model';

export const commandSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('medicine.save'),
      id: idSchema,
      data: medicineFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('medicine.archive'),
      id: idSchema,
      archived: z.boolean(),
    })
    .strict(),
  z
    .object({ type: z.literal('batch.add'), id: idSchema, data: batchFields })
    .strict(),
  z
    .object({
      type: z.literal('batch.update'),
      id: idSchema,
      data: batchFields.omit({ medicineId: true, quantity: true }),
    })
    .strict(),
  z
    .object({
      type: z.literal('batch.adjust'),
      id: idSchema,
      quantity: quantitySchema,
      reason: notesSchema.min(1),
    })
    .strict(),
  z.object({ type: z.literal('batch.discard'), id: idSchema }).strict(),
  z
    .object({
      type: z.literal('regimen.add'),
      id: idSchema,
      data: regimenFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('regimen.status'),
      id: idSchema,
      status: regimenStatusSchema,
      seen: timestampSchema.optional(),
    })
    .strict(),
  // A new version of a plan. It applies from its start date; the replaced one ends the day before.
  z
    .object({
      type: z.literal('regimen.change'),
      id: idSchema,
      replaces: idSchema,
      /** When any version of the plan was last updated, to refuse a change of an outdated one. */
      seen: timestampSchema,
      /** Whether the replaced plan has started. The person's own date decides. */
      started: z.boolean(),
      data: regimenFields,
    })
    .strict(),
  // Cancels a change that has not started, so the plan goes on as before.
  z
    .object({
      type: z.literal('regimen.keep'),
      id: idSchema,
      seen: timestampSchema,
    })
    .strict(),
  z
    .object({ type: z.literal('dose.record'), id: idSchema, data: doseFields })
    .strict(),
  z
    .object({
      type: z.literal('dose.void'),
      id: idSchema,
      reason: notesSchema.min(1),
      returnStock: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal('episode.add'),
      id: idSchema,
      data: episodeFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('episode.resolve'),
      id: idSchema,
      at: timestampSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('observation.add'),
      id: idSchema,
      data: observationFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('consultation.add'),
      id: idSchema,
      data: consultationFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('profile.save'),
      id: idSchema,
      data: profileFields,
    })
    .strict(),
  z
    .object({
      type: z.literal('preferences.save'),
      id: idSchema,
      theme: z.enum(['system', 'light', 'dark']),
    })
    .strict(),
]);
export type Command = z.infer<typeof commandSchema>;

export interface Mutation {
  operationId: string;
  commands: Command[];
}

export class DomainError extends UserError {
  constructor(key: ErrorKey) {
    super(message(key));
    this.name = 'DomainError';
  }
}
