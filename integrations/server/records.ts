import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { applyRecordMutation } from '../../src/application/service';
import {
  changeCommands,
  describeChange,
  translateChange,
  undoCommands,
} from '../../src/application/connected/changes';
import {
  aiWriteSettingsSchema,
  directSaveKinds,
  proposalInputSchema,
  type AiWriteSettings,
  ownerReviewSchema,
  reviewSchema,
  type ProposalInput,
  type OwnerReview,
  type Review,
} from '../../src/application/connected/contracts';
import {
  commandSchema,
  type Command,
  type Mutation,
} from '../../src/domain/commands';
import {
  emptyState,
  exportSchema,
  idSchema,
  type State,
} from '../../src/domain/model';
import { validateState } from '../../src/domain/invariants';
import { english } from '../../src/i18n';
import { Database, hash, RequestError } from './database';

export const mutationSchema = z
  .object({
    operationId: idSchema,
    commands: z.array(commandSchema).min(1).max(20),
    version: z.number().int().nonnegative(),
  })
  .strict();
const savedProposal = ownerReviewSchema.extend({
  grantId: idSchema,
  operationId: idSchema,
  version: z.number().int(),
  commands: z.array(commandSchema),
  requestHash: z.string(),
  requestKey: z.string(),
  clientId: z.string().optional(),
  undo: z.array(commandSchema).optional(),
  // Set when undo is only correct while no later change touched the records.
  undoVersion: z.number().int().optional(),
});
const storedProposal = z.union([
  savedProposal,
  z.object({ pruned: z.literal(true), requestKeyHash: z.string() }),
]);
/** The connection that a request came through. A client gets a new one each time it reconnects. */
type ClientGrant = { id: string; clientId?: string };
const wasSaved = (p: z.infer<typeof savedProposal>) =>
  p.status === 'applied' || p.status === 'undone';
/** After a client reconnects, a retry must find the change that it already saved. */
const savedForClient = (
  p: z.infer<typeof savedProposal>,
  clientId: string | undefined,
) => clientId !== undefined && p.clientId === clientId && wasSaved(p);
const reviewNotAvailable = () =>
  new RequestError(404, 'error.reviewUnavailable');
const defaultAiWrites: AiWriteSettings = { directSave: true };
/** An adjustment that was undone does not count. Its undo always follows it directly. */
function countedAfterDose(state: State, doseId: string, batchId: string) {
  const recorded = state.audit.findIndex(
    (entry) => entry.action === 'dose.record' && entry.entityId === doseId,
  );
  const counts: State['audit'] = [];
  for (const entry of state.audit.slice(recorded + 1)) {
    if (entry.action !== 'batch.adjust' || entry.entityId !== batchId) continue;
    const undone =
      entry.reason === english.tr('review.undoReason') &&
      counts.at(-1)?.quantityBefore === entry.quantityAfter;
    if (undone) counts.pop();
    else counts.push(entry);
  }
  return counts.length > 0;
}
/** The owner's list of requests holds every stored draft. */
const draftBytes = 100_000;
/** Assistants stop here, so the owner always has room to undo, correct and add records. */
const assistantRecordBytes = 900_000;
function assertAssistantRoom(state: State) {
  if (
    new TextEncoder().encode(JSON.stringify(state)).length >
    assistantRecordBytes
  )
    throw new RequestError(413, 'error.recordsTooLarge');
}
const operationSchema = z.object({ hash: z.string() });
export class Records {
  constructor(
    private db: Database,
    private clock = () => new Date().toISOString(),
  ) {}
  private async assertVersion(subject: string, version: number) {
    const current = await this.db.records(subject);
    if (current.version !== version)
      throw new RequestError(409, 'error.recordsChanged');
    return current;
  }
  async execute(subject: string, raw: unknown) {
    const input = mutationSchema.parse(raw);
    return await this.db.atomic(async () => {
      const payloadHash = hash(JSON.stringify(input.commands));
      const prior = await this.db.get(
        `operations:${subject}`,
        input.operationId,
        operationSchema,
      );
      if (prior) {
        if (prior.hash !== payloadHash)
          throw new RequestError(409, 'error.requestIdUsed');
        return await this.db.records(subject);
      }
      const current = await this.assertVersion(subject, input.version);
      const state = applyRecordMutation(current.state, input, this.clock());
      await this.db.save(subject, state, current.version + 1);
      await this.db.put(`operations:${subject}`, input.operationId, {
        hash: payloadHash,
      });
      await this.db.audit(subject, 'records.change', 'owner', 'applied');
      return await this.db.records(subject);
    });
  }
  async import(subject: string, snapshot: unknown) {
    const incoming = validateState(exportSchema.parse(snapshot).state);
    if (incoming.dataset !== 'personal')
      throw new RequestError(400, 'error.sampleUpload');
    return await this.db.atomic(async () => {
      const current = await this.db.records(subject);
      if (current.version !== 0)
        throw new RequestError(409, 'error.spaceNotEmpty');
      // A one-time transfer assigns the provisioned identity; no remote client supplies another user's subject.
      const state: State = {
        ...incoming,
        profile: { ...incoming.profile, id: subject },
      };
      await this.db.save(subject, state, 1);
      await this.db.audit(subject, 'records.import', 'owner', 'applied');
      return await this.db.records(subject);
    });
  }
  async erase(subject: string, version: number) {
    return await this.db.atomic(async () => {
      const current = await this.assertVersion(subject, version);
      await this.db.save(subject, emptyState(subject), current.version + 1);
      for (const namespace of ['proposals', 'operations', 'settings'])
        await this.db.clear(`${namespace}:${subject}`);
      // The caller revokes all external grants in this same transaction.
      return await this.db.records(subject);
    });
  }
  /** The access history is metadata and can be long, so it is removed in steps. */
  async eraseAudit(subject: string) {
    await this.db.purge(`audit:${subject}`);
  }
  private async findProposal(
    namespace: string,
    grant: ClientGrant,
    requestId: string,
  ) {
    const requestKey = `${grant.id}:${requestId}`;
    const keyHash = hash(requestKey);
    let own: z.infer<typeof savedProposal> | undefined;
    let earlier: typeof own;
    let pruned = false;
    for (const p of await this.db.list(namespace, storedProposal)) {
      if ('pruned' in p) pruned ||= p.requestKeyHash === keyHash;
      else if (p.requestKey === requestKey) own = p;
      else if (
        savedForClient(p, grant.clientId) &&
        p.requestKey === `${p.grantId}:${requestId}`
      )
        earlier = p;
    }
    const found = own && wasSaved(own) ? own : (earlier ?? own);
    if (!found && pruned) throw new RequestError(409, 'error.draftExpired');
    return found;
  }
  async propose(
    subject: string,
    grantId: string,
    clientName: string,
    raw: ProposalInput,
    clientId?: string,
  ): Promise<Review> {
    const input = proposalInputSchema.parse(raw);
    return await this.db.atomic(async () => {
      const namespace = `proposals:${subject}`;
      const requestKey = `${grantId}:${input.requestId}`;
      const requestHash = hash(JSON.stringify(input));
      const previous = await this.findProposal(
        namespace,
        { id: grantId, clientId },
        input.requestId,
      );
      if (previous) {
        if (previous.requestHash !== requestHash)
          throw new RequestError(409, 'error.requestIdDifferent');
        return await this.visible(subject, previous);
      }
      if (
        (await this.list(subject)).filter((p) => p.status === 'pending')
          .length >= 20
      )
        throw new RequestError(429, 'error.reviewExistingFirst');
      const current = await this.db.records(subject);
      const commands = changeCommands(input.change, randomUUID);
      const mutation: Mutation = { operationId: randomUUID(), commands };
      // Preview uses exactly the same validated application transition as owner writes.
      assertAssistantRoom(
        applyRecordMutation(current.state, mutation, this.clock()),
      );
      const proposal = savedProposal.parse({
        id: randomUUID(),
        ...describeChange(input.change, current.state, english),
        translations: translateChange(input.change, current.state),
        userStatement: input.userStatement,
        status: 'pending',
        createdAt: this.clock(),
        expiresAt: new Date(
          Date.parse(this.clock()) + 10 * 60_000,
        ).toISOString(),
        clientName,
        grantId,
        clientId,
        ...mutation,
        version: current.version,
        requestHash,
        requestKey,
      });
      if (JSON.stringify(proposal).length > draftBytes)
        throw new RequestError(413, 'error.invalidFields');
      await this.db.put(namespace, proposal.id, proposal);
      await this.db.audit(subject, 'change.prepare', grantId, 'pending');
      return reviewSchema.parse(proposal);
    });
  }
  async aiWrites(subject: string): Promise<AiWriteSettings> {
    return (
      (await this.db.get(
        `settings:${subject}`,
        'ai-writes',
        aiWriteSettingsSchema,
      )) ?? defaultAiWrites
    );
  }
  async setAiWrites(subject: string, raw: unknown) {
    const settings = aiWriteSettingsSchema.parse(raw);
    await this.db.atomic(async () => {
      await this.db.put(`settings:${subject}`, 'ai-writes', settings);
      await this.db.audit(
        subject,
        'settings.ai-writes',
        'owner',
        settings.directSave ? 'direct' : 'review',
      );
    });
    return settings;
  }
  // Saves immediately when the grant was consented with direct saving, the owner allows it,
  // and the change has an undo. Otherwise this is exactly propose().
  async save(
    subject: string,
    grant: ClientGrant & { clientName: string; directWrite: boolean },
    raw: ProposalInput,
  ): Promise<Review> {
    const input = proposalInputSchema.parse(raw);
    return await this.db.atomic(async () => {
      const reviewInstead = () =>
        this.propose(
          subject,
          grant.id,
          grant.clientName,
          input,
          grant.clientId,
        );
      const direct =
        grant.directWrite &&
        (directSaveKinds as readonly string[]).includes(input.change.kind) &&
        (await this.aiWrites(subject)).directSave;
      if (!direct) return await reviewInstead();
      const namespace = `proposals:${subject}`;
      const requestKey = `${grant.id}:${input.requestId}`;
      const requestHash = hash(JSON.stringify(input));
      const previous = await this.findProposal(
        namespace,
        grant,
        input.requestId,
      );
      if (previous) {
        if (previous.requestHash !== requestHash)
          throw new RequestError(409, 'error.requestIdDifferent');
        return await this.visible(subject, previous);
      }
      const current = await this.db.records(subject);
      const commands = changeCommands(input.change, randomUUID);
      const mutation: Mutation = { operationId: randomUUID(), commands };
      const undo = undoCommands(input.change, commands, current.state);
      if (!undo) return await reviewInstead();
      const state = applyRecordMutation(current.state, mutation, this.clock());
      assertAssistantRoom(state);
      await this.db.save(subject, state, current.version + 1);
      const saved = savedProposal.parse({
        id: randomUUID(),
        ...describeChange(input.change, current.state, english),
        translations: translateChange(input.change, current.state),
        userStatement: input.userStatement,
        status: 'applied',
        source: 'direct',
        createdAt: this.clock(),
        expiresAt: this.clock(),
        clientName: grant.clientName,
        grantId: grant.id,
        clientId: grant.clientId,
        ...mutation,
        version: current.version,
        requestHash,
        requestKey,
        undo: undo.commands,
        ...(undo.needsUnchangedRecords && { undoVersion: current.version + 1 }),
      });
      await this.db.put(namespace, saved.id, saved);
      await this.db.audit(subject, 'change.save', grant.id, 'applied');
      return reviewSchema.parse(saved);
    });
  }
  async undo(subject: string, id: string): Promise<Review> {
    return await this.db.atomic(async () => {
      const namespace = `proposals:${subject}`;
      const p = await this.db.get(namespace, id, storedProposal);
      if (!p || 'pruned' in p) throw reviewNotAvailable();
      if (p.status === 'undone') return reviewSchema.parse(p);
      if (p.source !== 'direct' || p.status !== 'applied' || !p.undo)
        throw new RequestError(409, 'error.undoOnlySaved');
      const current = await this.db.records(subject);
      if (p.undoVersion !== undefined && current.version !== p.undoVersion)
        throw new RequestError(409, 'error.undoStockMoved');
      // A dose's stock can only go back to a batch that still exists and that nobody counted
      // after the dose; otherwise just void it.
      const reason = english.tr('review.undoReason');
      const commands = p.undo.map((command): Command => {
        if (command.type === 'batch.adjust') return { ...command, reason };
        if (command.type !== 'dose.void') return command;
        if (!command.returnStock) return { ...command, reason };
        const dose = current.state.doses.find((d) => d.id === command.id);
        const batch = current.state.batches.find((b) => b.id === dose?.batchId);
        return batch &&
          !batch.discarded &&
          !countedAfterDose(current.state, command.id, batch.id)
          ? { ...command, reason }
          : { ...command, reason, returnStock: false };
      });
      const state = applyRecordMutation(
        current.state,
        { operationId: randomUUID(), commands },
        this.clock(),
      );
      await this.db.save(subject, state, current.version + 1);
      p.status = 'undone';
      await this.db.put(namespace, id, p);
      await this.db.audit(subject, 'change.undo', p.grantId, 'undone');
      return reviewSchema.parse(p);
    });
  }
  private async currentStatus(
    subject: string,
    p: z.infer<typeof savedProposal>,
  ): Promise<Review['status']> {
    if (p.status !== 'pending') return p.status;
    if (Date.parse(p.expiresAt) <= Date.parse(this.clock())) return 'expired';
    const { version } = await this.db.records(subject);
    return version === p.version ? 'pending' : 'stale';
  }
  private async visible(
    subject: string,
    p: z.infer<typeof savedProposal>,
  ): Promise<Review> {
    const status = await this.currentStatus(subject, p);
    return reviewSchema.parse({ ...p, status });
  }
  /** For the owner's own screen, so it includes the translations. */
  async list(subject: string): Promise<OwnerReview[]> {
    const reviews: OwnerReview[] = [];
    for (const p of await this.db.list(`proposals:${subject}`, storedProposal))
      if (!('pruned' in p))
        reviews.push(
          ownerReviewSchema.parse({
            ...p,
            status: await this.currentStatus(subject, p),
          }),
        );
    return reviews.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async cancelGrant(subject: string, grantId?: string) {
    await this.db.rejectPendingDrafts(`proposals:${subject}`, grantId);
  }
  async get(
    subject: string,
    grantId: string,
    id: string,
    clientId?: string,
  ): Promise<Review> {
    const p = await this.db.get(`proposals:${subject}`, id, storedProposal);
    if (
      !p ||
      'pruned' in p ||
      (p.grantId !== grantId && !savedForClient(p, clientId))
    )
      throw reviewNotAvailable();
    return await this.visible(subject, p);
  }
  async decide(
    subject: string,
    id: string,
    approve: boolean,
    authorizeGrant: (grantId: string) => void | Promise<void>,
  ): Promise<Review> {
    return await this.db.atomic(async () => {
      const namespace = `proposals:${subject}`;
      const p = await this.db.get(namespace, id, storedProposal);
      if (!p || 'pruned' in p) throw reviewNotAvailable();
      if (
        (p.status === 'applied' && approve) ||
        (p.status === 'rejected' && !approve)
      )
        return reviewSchema.parse(p);
      if (p.status !== 'pending')
        throw new RequestError(409, 'error.reviewDone');
      if (approve) {
        await authorizeGrant(p.grantId);
        if ((await this.visible(subject, p)).status !== 'pending')
          throw new RequestError(409, 'error.reviewStale');
        const current = await this.assertVersion(subject, p.version);
        const state = applyRecordMutation(current.state, p, this.clock());
        await this.db.save(subject, state, current.version + 1);
      }
      p.status = approve ? 'applied' : 'rejected';
      await this.db.put(namespace, id, p);
      await this.db.audit(subject, 'change.review', p.grantId, p.status);
      return reviewSchema.parse(p);
    });
  }
}
