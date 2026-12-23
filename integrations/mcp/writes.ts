import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { OAuthError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { z } from 'zod';
import {
  proposalInputSchema,
  reviewSchema,
  type ProposalInput,
  type Review,
} from '../../src/application/connected/contracts';
import { idSchema } from '../../src/domain/model';
import { UserError } from '../../src/i18n';

export interface AuthorizedWriter {
  prepare(input: ProposalInput): Promise<Review>;
  save(input: ProposalInput): Promise<Review>;
  status(id: string): Promise<Review>;
  reviewUrl: string;
}
/** Says only what is known: an assistant that is wrongly told "not saved" can record a dose twice. */
function writeFailure(error: unknown, action: 'prepared' | 'saved') {
  let text = `MedKit could not confirm the result. The change may already be ${action}. Retry with the same requestId and identical input.`;
  if (
    error instanceof UserError &&
    'key' in error.detail &&
    error.detail.key === 'error.requestIdDifferent'
  )
    text =
      'This request ID belongs to an earlier change with different details, and that change may already be saved. This call saved nothing. Read the current records before you try again. Use a new request ID only for a different change.';
  else if (
    error instanceof UserError ||
    error instanceof z.ZodError ||
    error instanceof OAuthError
  )
    text = `The change could not be ${action}. Check permissions and record details. This call saved nothing.`;
  return { isError: true, content: [{ type: 'text' as const, text }] };
}
export function registerWriteTools(
  server: McpServer,
  writer: AuthorizedWriter,
) {
  const outputSchema = z.object({
    review: reviewSchema,
    reviewUrl: z.string().url(),
    recorded: z.boolean(),
  });
  const result = (review: Review) => {
    const output = outputSchema.parse({
      review,
      reviewUrl: `${writer.reviewUrl}?review=${review.id}`,
      recorded: review.status === 'applied',
    });
    return {
      structuredContent: output,
      content: [{ type: 'text' as const, text: JSON.stringify(output) }],
    };
  };
  server.registerTool(
    'prepare_record_change',
    {
      description:
        'Prepare a medicine, batch, actual dose, symptom, recovery, stock adjustment, or dose correction for the owner to review in MedKit. This does NOT save a medical record. Prefer save_record_change when the user has confirmed the details in this conversation. Use only an explicit user request; a suggestion or schedule is never evidence of consumption. Ask for missing identity, amount, unit, time, and batch details; never infer these. Preserve requestId and identical input when retrying. The owner must open reviewUrl and confirm. Never claim the change was recorded until status is applied. No prescription plans or diagnoses can be changed. Extracted labels remain unverified: an OTC or prescription classification you read from the package is kept in the medicine notes with its source, and the owner confirms the classification in MedKit.',
      inputSchema: proposalInputSchema,
      outputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        return result(await writer.prepare(input));
      } catch (error) {
        return writeFailure(error, 'prepared');
      }
    },
  );
  server.registerTool(
    'save_record_change',
    {
      description:
        'Save a new medicine, stock batch, actual dose, or stock adjustment to MedKit. Before calling this, show the user a short summary of exactly what will be saved (name, strength, amount, unit, time, batch, expiry) and get their explicit yes in this conversation; a photo, a schedule, or your own reading of a label is never that yes. Ask for missing identity, amount, unit, time, and batch details; never infer these. Preserve requestId and identical input when retrying. If recorded is true the change is saved and the owner can undo it in MedKit Connections. If the owner turned direct saving off, this connection was authorized before direct saving existed, or the change is a symptom, recovery, or dose correction, it is prepared for review instead: share reviewUrl and say it is not saved yet. Never claim a change was saved unless recorded is true. No prescription plans or diagnoses can be changed. Extracted labels remain unverified: an OTC or prescription classification you read from the package is kept in the medicine notes with its source, and the owner confirms the classification in MedKit.',
      inputSchema: proposalInputSchema,
      outputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        return result(await writer.save(input));
      } catch (error) {
        return writeFailure(error, 'saved');
      }
    },
  );
  server.registerTool(
    'get_record_change_status',
    {
      description:
        'Read the status of this connection’s change. Only applied means the record is saved. Undone means the owner reversed a saved change. Pending requests expire after ten minutes and become stale when records change.',
      inputSchema: z.object({ id: idSchema }).strict(),
      outputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        return result(await writer.status(id));
      } catch {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: 'This change is unavailable or access was revoked.',
            },
          ],
        };
      }
    },
  );
}
