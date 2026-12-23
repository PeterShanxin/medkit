import { ZodError } from 'zod';
import { type English, type MessageKey } from './catalog';
import { english, message, type Message } from './localizer';

export type ErrorKey = Exclude<
  `error.${keyof English['error'] & string}`,
  `error.field${string}`
>;

/** An error to show to a person. `message` stays English for logs and MCP. */
export class UserError extends Error {
  readonly detail: Message;
  constructor(detail: Message) {
    super(english.say(detail));
    this.name = 'UserError';
    this.detail = detail;
  }
}

export function userError(key: ErrorKey): UserError {
  return new UserError(message(key));
}

/** Options for a Zod check that keep its message key next to the English text. */
export function rule(key: ErrorKey) {
  return { message: english.tr(key), params: { key } };
}

const fields = new Map<PropertyKey, MessageKey>([
  ['name', 'error.field_name'],
  ['genericName', 'error.field_genericName'],
  ['aliases', 'error.field_aliases'],
  ['per', 'error.field_per'],
  ['form', 'error.field_form'],
  ['classificationSource', 'error.field_classificationSource'],
  ['quantity', 'error.field_quantity'],
  ['amount', 'error.field_amount'],
  ['lowStockAt', 'error.field_lowStockAt'],
  ['expiresOn', 'error.field_expiresOn'],
  ['acquiredOn', 'error.field_acquiredOn'],
  ['location', 'error.field_location'],
  ['instructions', 'error.field_instructions'],
  ['times', 'error.field_times'],
  ['startOn', 'error.field_startOn'],
  ['endOn', 'error.field_endOn'],
  ['title', 'error.field_title'],
  ['symptom', 'error.field_symptom'],
  ['notes', 'error.field_notes'],
  ['diagnosis', 'error.field_diagnosis'],
  ['allergies', 'error.field_allergies'],
  ['riskNotes', 'error.field_riskNotes'],
  ['reason', 'error.field_reason'],
  ['at', 'error.field_at'],
  ['onsetAt', 'error.field_at'],
]);

const ingredientFields = new Map<PropertyKey, MessageKey>([
  ['name', 'error.field_ingredient'],
  ['amount', 'error.field_strength'],
]);

function fieldMessage(issue: ZodError['issues'][number]): Message {
  const path = issue.path.filter((part) => typeof part !== 'number');
  const name = path.at(-1);
  const field =
    name !== undefined &&
    ((path.includes('ingredients') && ingredientFields.get(name)) ||
      fields.get(name));
  if (!field) return message('error.checkFields');
  const params = { field: { key: field } };
  if (issue.code === 'too_small' && issue.origin === 'string')
    return message('error.fieldRequired', params);
  if (issue.code === 'too_big' && issue.origin === 'string')
    return message('error.fieldTooLong', params);
  return message('error.fieldInvalid', params);
}

/** Finds the message to show for a caught error. Unknown errors use the fallback. */
export function errorMessage(cause: unknown, fallback: MessageKey): Message {
  return cause instanceof UserError
    ? cause.detail
    : message(fallback as 'error.checkFields');
}

/** The same for a form, where a failed check is about something the person entered. */
export function formErrorMessage(
  cause: unknown,
  fallback: MessageKey,
): Message {
  if (cause instanceof ZodError) {
    for (const issue of cause.issues)
      if (issue.code === 'custom' && issue.params?.key)
        return message(issue.params.key as ErrorKey);
    if (cause.issues[0]) return fieldMessage(cause.issues[0]);
  }
  return errorMessage(cause, fallback);
}
