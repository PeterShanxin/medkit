import type { State } from '../domain/model';
import { english } from '../i18n';

const recordedAt = (state: State, doseId: string) =>
  state.audit.findIndex(
    (entry) => entry.action === 'dose.record' && entry.entityId === doseId,
  );

/** The record that a dose replaced, back to the first one. A correction is one change. */
export function firstRecord(state: State, doseId: string): string {
  const change = state.audit[recordedAt(state, doseId)]?.id;
  const replaced = state.audit.find(
    (entry) => entry.action === 'dose.void' && entry.id === change,
  );
  return replaced ? firstRecord(state, replaced.entityId) : doseId;
}

/** Whether someone changed the stock of a batch by hand between two moments. */
export function stockEdited(before: State, after: State, batchId: string) {
  const edits = (state: State) =>
    state.audit.filter(
      (entry) =>
        entry.entityId === batchId && entry.action.startsWith('batch.'),
    ).length;
  return edits(before) !== edits(after);
}

/**
 * Whether the quantity of a batch was entered after the dose was recorded. It is right as it
 * is then: the person looked at the package when the dose was already out of it.
 */
export function countedAfter(state: State, doseId: string, batchId: string) {
  const recorded = recordedAt(state, doseId);
  return (
    recorded >= 0 &&
    stockCounts(state.audit.slice(recorded + 1), batchId).length > 0
  );
}

/** A batch can be added with its starting quantity long after it was acquired. */
export function recountedAfter(state: State, batchId: string, at: string) {
  const time = Date.parse(at);
  return stockCounts(state.audit, batchId).some(
    (entry) => entry.action === 'batch.adjust' && Date.parse(entry.at) > time,
  );
}

function stockCounts(entries: State['audit'], batchId: string) {
  const counts: State['audit'] = [];
  for (const entry of entries) {
    if (entry.entityId !== batchId) continue;
    if (entry.action === 'batch.add') counts.push(entry);
    if (entry.action !== 'batch.adjust') continue;
    // Undoing a saved change writes the old quantity back, directly after that change.
    const undone =
      entry.reason === english.tr('review.undoReason') &&
      counts.at(-1)?.quantityBefore === entry.quantityAfter;
    if (undone) counts.pop();
    else counts.push(entry);
  }
  return counts;
}
