import { pairKey } from './duplicates';
import { buildMergedRecord, survivorId, type FieldChoice } from './merge';
import { DEFAULT_PROFILE, diffProfiles, type RuleProfile } from './profile';
import { CONTACT_FIELDS, type AuditEntry, type ContactRecord, type FieldChange, type Issue } from './types';

/**
 * All application state changes go through this reducer. It is pure (no
 * React, no dates read inside) so every business action is unit-tested and
 * every change lands in the audit log.
 */
export interface WorkbenchState {
  fileName: string;
  records: ContactRecord[];
  /** The records exactly as imported, kept for the before/after comparison. */
  original: ContactRecord[];
  dismissedPairs: string[];
  audit: AuditEntry[];
  /** Snapshots taken before each undoable change, newest last. */
  undoStack: UndoStep[];
  /** Which rules run and how strict matching is. Kept across imports: it is configuration, not data. */
  profile: RuleProfile;
}

/**
 * What the data looked like just before audit entry `entryId` was written.
 * Records are immutable, so a snapshot is an array of references, not a deep copy.
 */
export interface UndoStep {
  entryId: number;
  records: ContactRecord[];
  dismissedPairs: string[];
  profile: RuleProfile;
}

/** How many merges a batch-merge audit summary names before "and N more". */
export const SUMMARY_MERGES = 5;

/** How many steps can be undone. Older snapshots are dropped first. */
export const UNDO_LIMIT = 50;

export type Action =
  | { type: 'import'; fileName: string; records: ContactRecord[]; at: string }
  | { type: 'applyFixes'; issues: Issue[]; at: string }
  | { type: 'merge'; recordIds: string[]; choices: FieldChoice[]; at: string }
  | { type: 'mergeBatch'; merges: { recordIds: string[]; choices: FieldChoice[] }[]; at: string }
  | { type: 'dismissPairs'; pairs: { a: string; b: string }[]; at: string }
  | { type: 'editField'; recordId: string; field: (typeof CONTACT_FIELDS)[number]; value: string; at: string }
  | { type: 'setProfile'; profile: RuleProfile; at: string }
  | { type: 'undo'; at: string }
  | { type: 'reset' };

export const initialState: WorkbenchState = {
  fileName: '',
  records: [],
  original: [],
  dismissedPairs: [],
  audit: [],
  undoStack: [],
  profile: DEFAULT_PROFILE,
};

const nextId = (audit: AuditEntry[]) => (audit.length ? audit[audit.length - 1].id + 1 : 1);

/** The last undo step, or undefined when there is nothing to undo. Used to label the Undo button. */
export function lastUndoable(state: WorkbenchState): AuditEntry | undefined {
  const step = state.undoStack.at(-1);
  return step && state.audit.find((e) => e.id === step.entryId);
}

const UNDOABLE = new Set<Action['type']>(['applyFixes', 'merge', 'mergeBatch', 'dismissPairs', 'editField', 'setProfile']);

interface MergeResult {
  records: ContactRecord[];
  keepId: string;
  removed: string[];
  changes: FieldChange[];
}

/** Applies one merge to a record list, or returns null if it cannot be applied as given. */
function mergeInto(records: ContactRecord[], ids: string[], choices: FieldChoice[]): MergeResult | null {
  if (ids.length < 2 || new Set(ids).size !== ids.length) return null;
  const toMerge = records.filter((r) => ids.includes(r.id));
  if (toMerge.length !== ids.length) return null;

  const merged = buildMergedRecord(ids, choices);
  const keepId = survivorId(ids);
  const survivor = toMerge.find((r) => r.id === keepId)!;
  const removed = ids.filter((id) => id !== keepId);
  return {
    records: records.filter((r) => !removed.includes(r.id)).map((r) => (r.id === keepId ? merged : r)),
    keepId,
    removed,
    changes: choices
      .filter((c) => c.value !== survivor[c.field])
      .map((c) => ({ field: c.field, from: survivor[c.field], to: c.value, source: `${c.fromRecordId} (${c.rule})` })),
  };
}

/**
 * Public reducer: applies the action, and for every change that went through
 * (the state object changed) remembers how the data looked before it.
 */
export function reducer(state: WorkbenchState, action: Action): WorkbenchState {
  const next = apply(state, action);
  if (next === state || !UNDOABLE.has(action.type)) return next;
  const step: UndoStep = {
    entryId: next.audit.at(-1)!.id,
    records: state.records,
    dismissedPairs: state.dismissedPairs,
    profile: state.profile,
  };
  return { ...next, undoStack: [...state.undoStack, step].slice(-UNDO_LIMIT) };
}

function apply(state: WorkbenchState, action: Action): WorkbenchState {
  switch (action.type) {
    case 'import':
      return {
        fileName: action.fileName,
        records: action.records,
        original: action.records,
        dismissedPairs: [],
        undoStack: [],
        profile: state.profile,
        audit: [
          {
            id: 1,
            at: action.at,
            action: 'import',
            recordIds: [],
            summary: `Imported ${action.records.length} records from ${action.fileName} (rule profile: ${state.profile.name})`,
            changes: [],
          },
        ],
      };

    case 'applyFixes': {
      const fixes = action.issues.filter((i) => i.suggestedValue !== undefined);
      if (!fixes.length) return state;
      const byRecord = new Map<string, Issue[]>();
      for (const fix of fixes) byRecord.set(fix.recordId, [...(byRecord.get(fix.recordId) ?? []), fix]);

      const changes: (FieldChange & { recordId: string })[] = [];
      const records = state.records.map((record) => {
        const recordFixes = byRecord.get(record.id);
        if (!recordFixes) return record;
        const updated = { ...record };
        for (const fix of recordFixes) {
          if (updated[fix.field] === fix.suggestedValue) continue;
          changes.push({ recordId: record.id, field: fix.field, from: updated[fix.field], to: fix.suggestedValue!, source: fix.rule });
          updated[fix.field] = fix.suggestedValue!;
        }
        return updated;
      });
      if (!changes.length) return state;

      const recordIds = [...new Set(changes.map((c) => c.recordId))];
      return {
        ...state,
        records,
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'auto-fix',
            recordIds,
            summary: `Applied ${changes.length} formatting fix${changes.length === 1 ? '' : 'es'} to ${recordIds.length} record${recordIds.length === 1 ? '' : 's'}`,
            changes: changes.map(({ recordId, ...c }) => ({ ...c, source: `${recordId}: ${c.source}` })),
          },
        ],
      };
    }

    case 'merge': {
      const result = mergeInto(state.records, action.recordIds, action.choices);
      if (!result) return state;
      return {
        ...state,
        records: result.records,
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'merge',
            recordIds: action.recordIds,
            summary: `Merged ${result.removed.join(', ')} into ${result.keepId}`,
            changes: result.changes,
          },
        ],
      };
    }

    case 'mergeBatch': {
      // All or nothing: if any group overlaps another or refers to a record
      // that no longer exists, nothing is merged.
      if (!action.merges.length) return state;
      const allIds = action.merges.flatMap((m) => m.recordIds);
      if (new Set(allIds).size !== allIds.length) return state;

      let records = state.records;
      const changes: FieldChange[] = [];
      const parts: string[] = [];
      for (const m of action.merges) {
        const result = mergeInto(records, m.recordIds, m.choices);
        if (!result) return state;
        records = result.records;
        parts.push(`${result.removed.join(', ')} into ${result.keepId}`);
        // Prefix with the surviving record, so the audit CSV says which merge each change belongs to.
        changes.push(...result.changes.map((c) => ({ ...c, source: `${result.keepId} ← ${c.source}` })));
      }
      const n = action.merges.length;
      return {
        ...state,
        records,
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'batch-merge',
            recordIds: allIds,
            // The summary names the first few merges; every record ID is in recordIds and the audit CSV.
            summary: `Merged ${n} duplicate group${n === 1 ? '' : 's'} (${allIds.length} records → ${n}): ${parts.slice(0, SUMMARY_MERGES).join('; ')}${
              n > SUMMARY_MERGES ? `; and ${n - SUMMARY_MERGES} more` : ''
            }`,
            changes,
          },
        ],
      };
    }

    case 'dismissPairs': {
      const keys = [...new Set(action.pairs.map((p) => pairKey(p.a, p.b)))].filter((k) => !state.dismissedPairs.includes(k));
      if (!keys.length) return state;
      const recordIds = [...new Set(keys.flatMap((k) => k.split('|')))];
      return {
        ...state,
        dismissedPairs: [...state.dismissedPairs, ...keys],
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'dismiss-duplicate',
            recordIds,
            summary:
              keys.length === 1
                ? `Marked ${recordIds[0]} and ${recordIds[1]} as different people`
                : `Marked ${keys.length} pairs among ${recordIds.join(', ')} as different people`,
            changes: [],
          },
        ],
      };
    }

    case 'editField': {
      const record = state.records.find((r) => r.id === action.recordId);
      if (!record || record[action.field] === action.value) return state;
      return {
        ...state,
        records: state.records.map((r) => (r.id === action.recordId ? { ...r, [action.field]: action.value } : r)),
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'edit',
            recordIds: [action.recordId],
            summary: `Edited ${action.field} on ${action.recordId}`,
            changes: [{ field: action.field, from: record[action.field], to: action.value, source: 'reviewer' }],
          },
        ],
      };
    }

    case 'setProfile': {
      const settings = diffProfiles(state.profile, action.profile);
      if (!settings.length) return state;
      return {
        ...state,
        profile: action.profile,
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'profile',
            recordIds: [],
            summary: `Changed rule profile "${action.profile.name}" (${settings.length} setting${settings.length === 1 ? '' : 's'})`,
            changes: [],
            settings,
          },
        ],
      };
    }

    case 'undo': {
      const step = state.undoStack.at(-1);
      const undone = step && state.audit.find((e) => e.id === step.entryId);
      if (!step || !undone) return state;

      const currentIds = new Set(state.records.map((r) => r.id));
      const restored = step.records.filter((r) => !currentIds.has(r.id)).map((r) => r.id);
      return {
        ...state,
        records: step.records,
        dismissedPairs: step.dismissedPairs,
        profile: step.profile,
        undoStack: state.undoStack.slice(0, -1),
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'undo',
            recordIds: undone.recordIds,
            summary: `Undid #${undone.id} (${undone.summary})${restored.length ? `; restored ${restored.join(', ')}` : ''}`,
            // The reverse of each original change, so the audit CSV shows values going back.
            changes: undone.changes.map((c) => ({ ...c, from: c.to, to: c.from, source: `undo of #${undone.id}` })),
            undoes: undone.id,
            ...(undone.settings && { settings: undone.settings.map((c) => ({ ...c, from: c.to, to: c.from })) }),
          },
        ],
      };
    }

    case 'reset':
      // "Start over" clears the data; the team's rule profile stays.
      return { ...initialState, profile: state.profile };
  }
}
