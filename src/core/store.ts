import { pairKey } from './duplicates';
import { buildMergedRecord, survivorId, type FieldChoice } from './merge';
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
}

export type Action =
  | { type: 'import'; fileName: string; records: ContactRecord[]; at: string }
  | { type: 'applyFixes'; issues: Issue[]; at: string }
  | { type: 'merge'; recordIds: string[]; choices: FieldChoice[]; at: string }
  | { type: 'dismissPair'; a: string; b: string; at: string }
  | { type: 'editField'; recordId: string; field: (typeof CONTACT_FIELDS)[number]; value: string; at: string }
  | { type: 'reset' };

export const initialState: WorkbenchState = {
  fileName: '',
  records: [],
  original: [],
  dismissedPairs: [],
  audit: [],
};

const nextId = (audit: AuditEntry[]) => (audit.length ? audit[audit.length - 1].id + 1 : 1);

export function reducer(state: WorkbenchState, action: Action): WorkbenchState {
  switch (action.type) {
    case 'import':
      return {
        fileName: action.fileName,
        records: action.records,
        original: action.records,
        dismissedPairs: [],
        audit: [
          {
            id: 1,
            at: action.at,
            action: 'import',
            recordIds: [],
            summary: `Imported ${action.records.length} records from ${action.fileName}`,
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
      const ids = action.recordIds;
      const toMerge = state.records.filter((r) => ids.includes(r.id));
      if (toMerge.length !== ids.length || ids.length < 2) return state;

      const merged = buildMergedRecord(ids, action.choices);
      const keepId = survivorId(ids);
      const survivor = toMerge.find((r) => r.id === keepId)!;
      const removed = ids.filter((id) => id !== keepId);

      return {
        ...state,
        records: state.records.filter((r) => !removed.includes(r.id)).map((r) => (r.id === keepId ? merged : r)),
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'merge',
            recordIds: ids,
            summary: `Merged ${removed.join(', ')} into ${keepId}`,
            changes: action.choices
              .filter((c) => c.value !== survivor[c.field])
              .map((c) => ({ field: c.field, from: survivor[c.field], to: c.value, source: `${c.fromRecordId} (${c.rule})` })),
          },
        ],
      };
    }

    case 'dismissPair': {
      const key = pairKey(action.a, action.b);
      if (state.dismissedPairs.includes(key)) return state;
      return {
        ...state,
        dismissedPairs: [...state.dismissedPairs, key],
        audit: [
          ...state.audit,
          {
            id: nextId(state.audit),
            at: action.at,
            action: 'dismiss-duplicate',
            recordIds: [action.a, action.b],
            summary: `Marked ${action.a} and ${action.b} as different people`,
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

    case 'reset':
      return initialState;
  }
}
