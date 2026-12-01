import { describe, expect, it } from 'vitest';
import { proposeMerge } from '../merge';
import { auditToCsv, recordsToCsv } from '../exporters';
import { initialState, reducer, type WorkbenchState } from '../store';
import { validateAll } from '../rules';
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
    expect(state.audit).toEqual([expect.objectContaining({ id: 1, action: 'import', summary: 'Imported 2 records from inquiries.csv' })]);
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
    const once = reducer(imported(), { type: 'dismissPair', a: 'R2', b: 'R1', at: AT });
    expect(once.dismissedPairs).toEqual(['R1|R2']);
    expect(reducer(once, { type: 'dismissPair', a: 'R1', b: 'R2', at: AT })).toBe(once);
  });

  it('editField updates one value and logs it; no-op edits are ignored', () => {
    const state = imported();
    const next = reducer(state, { type: 'editField', recordId: 'R1', field: 'city', value: 'Halifax', at: AT });
    expect(next.records[0].city).toBe('Halifax');
    expect(next.audit.at(-1)!.changes).toEqual([{ field: 'city', from: 'Antigonish', to: 'Halifax', source: 'reviewer' }]);
    expect(reducer(next, { type: 'editField', recordId: 'R1', field: 'city', value: 'Halifax', at: AT })).toBe(next);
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
});
