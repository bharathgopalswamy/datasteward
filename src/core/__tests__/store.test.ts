import { describe, expect, it } from 'vitest';
import { proposeMerge } from '../merge';
import { auditToCsv, recordsToCsv } from '../exporters';
import { initialState, lastUndoable, reducer, UNDO_LIMIT, type WorkbenchState } from '../store';
import { validateAll } from '../rules';
import { DEFAULT_PROFILE, type RuleProfile } from '../profile';
import { makeRecord, REFERENCE_DATE } from './fixtures';

const AT = '2026-12-01T12:00:00.000Z';

function imported(records = [makeRecord({ id: 'R1' }), makeRecord({ id: 'R2', phone: '9025550123', updatedAt: '2026-11-20T09:00:00Z', program: 'Nursing' })]): WorkbenchState {
  return reducer(initialState, { type: 'import', fileName: 'inquiries.csv', records, at: AT });
}

describe('proposeMerge (survivorship rules)', () => {
  it('keeps agreed values, takes the newest on conflict and prefers valid values', () => {
    const older = makeRecord({ id: 'R1', program: 'Computer Science', updatedAt: '2026-01-01T00:00:00Z', phone: '(902) 555-0123', city: '' });
    const newer = makeRecord({ id: 'R2', program: 'Nursing', updatedAt: '2026-11-01T00:00:00Z', phone: '555-0199', city: 'Halifax' });
    const choices = Object.fromEntries(proposeMerge([older, newer]).map((c) => [c.field, c]));

    expect(choices.firstName).toMatchObject({ value: 'Ava', rule: 'all agree' });
    expect(choices.program).toMatchObject({ value: 'Nursing', fromRecordId: 'R2', rule: 'most recently updated' });
    expect(choices.phone).toMatchObject({ value: '(902) 555-0123', fromRecordId: 'R1', rule: 'only valid value' });
    expect(choices.city).toMatchObject({ value: 'Halifax', rule: 'only value' });
  });

  it('needs at least two records', () => {
    expect(() => proposeMerge([makeRecord()])).toThrow();
  });
});

describe('reducer', () => {
  it('import replaces the data and starts a new audit log', () => {
    const state = imported();
    expect(state.records).toHaveLength(2);
    expect(state.original).toBe(state.records);
    expect(state.audit).toEqual([expect.objectContaining({ id: 1, action: 'import', summary: 'Imported 2 records from inquiries.csv (rule profile: Default)' })]);
  });

  it('applyFixes changes only fixable fields and records each change', () => {
    const state = imported();
    const issues = validateAll(state.records, REFERENCE_DATE);
    const next = reducer(state, { type: 'applyFixes', issues, at: AT });

    expect(next.records[1].phone).toBe('(902) 555-0123');
    expect(next.original[1].phone).toBe('9025550123'); // original kept for comparison
    expect(next.audit[1]).toMatchObject({ action: 'auto-fix', recordIds: ['R2'], changes: [{ field: 'phone', from: '9025550123', to: '(902) 555-0123', source: 'R2: phone-format' }] });
    expect(reducer(next, { type: 'applyFixes', issues: validateAll(next.records, REFERENCE_DATE), at: AT })).toBe(next);
  });

  it('merge keeps the oldest ID, removes the others and logs the field changes', () => {
    const state = imported();
    const choices = proposeMerge(state.records);
    const next = reducer(state, { type: 'merge', recordIds: ['R1', 'R2'], choices, at: AT });

    expect(next.records.map((r) => r.id)).toEqual(['R1']);
    expect(next.records[0].program).toBe('Nursing');
    const entry = next.audit.at(-1)!;
    expect(entry).toMatchObject({ action: 'merge', summary: 'Merged R2 into R1' });
    expect(entry.changes).toContainEqual(expect.objectContaining({ field: 'program', from: 'Computer Science', to: 'Nursing' }));
  });

  it('ignores a merge for records that no longer exist', () => {
    const state = imported();
    expect(reducer(state, { type: 'merge', recordIds: ['R1', 'R9'], choices: [], at: AT })).toBe(state);
  });

  it('dismissing a pair is remembered once and audited', () => {
    const once = reducer(imported(), { type: 'dismissPairs', pairs: [{ a: 'R2', b: 'R1' }], at: AT });
    expect(once.dismissedPairs).toEqual(['R1|R2']);
    expect(once.audit.at(-1)).toMatchObject({ action: 'dismiss-duplicate', recordIds: ['R1', 'R2'], summary: 'Marked R1 and R2 as different people' });
    expect(reducer(once, { type: 'dismissPairs', pairs: [{ a: 'R1', b: 'R2' }], at: AT })).toBe(once);
  });

  it('dismissing a whole group writes one audit entry', () => {
    const state = imported([makeRecord({ id: 'R1' }), makeRecord({ id: 'R2' }), makeRecord({ id: 'R3' })]);
    const next = reducer(state, { type: 'dismissPairs', pairs: [{ a: 'R1', b: 'R2' }, { a: 'R2', b: 'R3' }, { a: 'R2', b: 'R1' }], at: AT });
    expect(next.dismissedPairs).toEqual(['R1|R2', 'R2|R3']);
    expect(next.audit).toHaveLength(2);
    expect(next.audit[1].summary).toBe('Marked 2 pairs among R1, R2, R3 as different people');
  });

  it('editField updates one value and logs it; no-op edits are ignored', () => {
    const state = imported();
    const next = reducer(state, { type: 'editField', recordId: 'R1', field: 'city', value: 'Halifax', at: AT });
    expect(next.records[0].city).toBe('Halifax');
    expect(next.audit.at(-1)!.changes).toEqual([{ field: 'city', from: 'Antigonish', to: 'Halifax', source: 'reviewer' }]);
    expect(reducer(next, { type: 'editField', recordId: 'R1', field: 'city', value: 'Halifax', at: AT })).toBe(next);
  });
});

describe('undo', () => {
  const fix = (state: WorkbenchState) => reducer(state, { type: 'applyFixes', issues: validateAll(state.records, REFERENCE_DATE), at: AT });

  it('has nothing to undo right after import', () => {
    const state = imported();
    expect(lastUndoable(state)).toBeUndefined();
    expect(reducer(state, { type: 'undo', at: AT })).toBe(state);
  });

  it('reverses safe fixes and logs the reverse changes without editing history', () => {
    const before = imported();
    const fixed = fix(before);
    expect(lastUndoable(fixed)).toMatchObject({ id: 2, action: 'auto-fix' });

    const undone = reducer(fixed, { type: 'undo', at: AT });
    expect(undone.records).toBe(before.records);
    expect(undone.audit.slice(0, 2)).toEqual(fixed.audit); // earlier entries untouched
    expect(undone.audit[2]).toMatchObject({
      id: 3,
      action: 'undo',
      undoes: 2,
      summary: 'Undid #2 (Applied 1 formatting fix to 1 record)',
      changes: [{ field: 'phone', from: '(902) 555-0123', to: '9025550123', source: 'undo of #2' }],
    });
    expect(lastUndoable(undone)).toBeUndefined();
  });

  it('brings merged records back', () => {
    const before = imported();
    const merged = reducer(before, { type: 'merge', recordIds: ['R1', 'R2'], choices: proposeMerge(before.records), at: AT });
    const undone = reducer(merged, { type: 'undo', at: AT });
    expect(undone.records.map((r) => r.id)).toEqual(['R1', 'R2']);
    expect(undone.records[0].program).toBe('Computer Science');
    expect(undone.audit.at(-1)!.summary).toBe('Undid #2 (Merged R2 into R1); restored R2');
  });

  it('reverses a "not the same person" decision', () => {
    const dismissed = reducer(imported(), { type: 'dismissPairs', pairs: [{ a: 'R1', b: 'R2' }], at: AT });
    expect(reducer(dismissed, { type: 'undo', at: AT }).dismissedPairs).toEqual([]);
  });

  it('undoes several steps newest first', () => {
    const fixed = fix(imported());
    const edited = reducer(fixed, { type: 'editField', recordId: 'R1', field: 'city', value: 'Halifax', at: AT });
    const once = reducer(edited, { type: 'undo', at: AT });
    expect(once.records[0].city).toBe('Antigonish');
    expect(once.records[1].phone).toBe('(902) 555-0123'); // fix still applied
    expect(lastUndoable(once)).toMatchObject({ id: 2 });

    const twice = reducer(once, { type: 'undo', at: AT });
    expect(twice.records[1].phone).toBe('9025550123');
    expect(twice.audit.map((e) => e.undoes)).toEqual([undefined, undefined, undefined, 3, 2]);
  });

  it('does not record a step for actions that changed nothing', () => {
    const state = imported();
    const same = reducer(state, { type: 'editField', recordId: 'R1', field: 'city', value: 'Antigonish', at: AT });
    expect(same.undoStack).toHaveLength(0);
  });

  it(`keeps at most ${UNDO_LIMIT} steps`, () => {
    let state = imported();
    for (let i = 0; i < UNDO_LIMIT + 5; i++) {
      state = reducer(state, { type: 'editField', recordId: 'R1', field: 'city', value: `City ${i}`, at: AT });
    }
    expect(state.undoStack).toHaveLength(UNDO_LIMIT);
    expect(state.undoStack[0].entryId).toBe(7); // entries 2–6 can no longer be undone
  });

  it('a new import or reset clears the history', () => {
    const fixed = fix(imported());
    expect(reducer(fixed, { type: 'import', fileName: 'b.csv', records: [makeRecord()], at: AT }).undoStack).toEqual([]);
    expect(reducer(fixed, { type: 'reset' }).undoStack).toEqual([]);
  });
});

describe('rule profile in the reducer', () => {
  const strict: RuleProfile = {
    ...structuredClone(DEFAULT_PROFILE),
    name: 'Strict',
    requiredFields: ['firstName', 'lastName', 'email', 'phone'],
    likelyThreshold: 0.85,
  };
  const setStrict = (state: WorkbenchState) => reducer(state, { type: 'setProfile', profile: strict, at: AT });

  it('applies a new profile and logs each changed setting', () => {
    const state = setStrict(imported());
    expect(state.profile).toBe(strict);
    expect(state.audit.at(-1)).toMatchObject({
      id: 2,
      action: 'profile',
      summary: 'Changed rule profile "Strict" (3 settings)',
      settings: [
        { setting: 'Profile name', from: 'Default', to: 'Strict' },
        { setting: 'Required fields', from: 'First name, Last name, Email', to: 'First name, Last name, Email, Phone' },
        { setting: '"Likely" threshold', from: '0.9', to: '0.85' },
      ],
    });
  });

  it('ignores a profile identical to the current one', () => {
    const state = imported();
    expect(reducer(state, { type: 'setProfile', profile: structuredClone(DEFAULT_PROFILE), at: AT })).toBe(state);
  });

  it('can be undone, and the undo entry shows the settings going back', () => {
    const undone = reducer(setStrict(imported()), { type: 'undo', at: AT });
    expect(undone.profile).toBe(DEFAULT_PROFILE);
    expect(undone.audit.at(-1)).toMatchObject({
      action: 'undo',
      undoes: 2,
      settings: expect.arrayContaining([{ setting: '"Likely" threshold', from: '0.85', to: '0.9' }]),
    });
  });

  it('undoing a later merge does not change the profile', () => {
    const state = reducer(setStrict(imported()), { type: 'editField', recordId: 'R1', field: 'city', value: 'Halifax', at: AT });
    expect(reducer(state, { type: 'undo', at: AT }).profile).toBe(strict);
  });

  it('is kept by a new import and by "start over"', () => {
    const state = setStrict(imported());
    const reimported = reducer(state, { type: 'import', fileName: 'b.csv', records: [makeRecord()], at: AT });
    expect(reimported.profile).toBe(strict);
    expect(reimported.audit[0].summary).toBe('Imported 1 records from b.csv (rule profile: Strict)');
    expect(reducer(state, { type: 'reset' }).profile).toBe(strict);
  });
});

describe('exporters', () => {
  it('exports records with readable headers', () => {
    const [header, row] = recordsToCsv([makeRecord()]).split('\r\n');
    expect(header.startsWith('Record ID,First name,Last name,Email')).toBe(true);
    expect(row.startsWith('R0001,Ava,MacDonald,ava.macdonald@example.ca')).toBe(true);
  });

  it('exports one audit row per field change', () => {
    const state = reducer(imported(), { type: 'applyFixes', issues: validateAll(imported().records, REFERENCE_DATE), at: AT });
    const lines = auditToCsv(state.audit).trim().split('\r\n');
    expect(lines[0]).toBe('Entry,Time,Action,Records,Summary,Field,From,To,Source');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain('auto-fix');
  });

  it('exports undo entries as their own rows', () => {
    const fixed = reducer(imported(), { type: 'applyFixes', issues: validateAll(imported().records, REFERENCE_DATE), at: AT });
    const lines = auditToCsv(reducer(fixed, { type: 'undo', at: AT }).audit).trim().split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[3]).toContain(',undo,');
    expect(lines[3]).toContain('undo of #2');
  });

  it('exports one row per changed profile setting', () => {
    const state = reducer(imported(), { type: 'setProfile', profile: { ...structuredClone(DEFAULT_PROFILE), minAge: 16 }, at: AT });
    const lines = auditToCsv(state.audit).trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain(',profile,');
    expect(lines[2]).toContain('Minimum age,14,16,rule profile');
  });
});
