import { describe, expect, it } from 'vitest';
import { isLikelyConnected, planBatchMerge } from '../batchMerge';
import { generateDemoRecords } from '../demoData';
import { findDuplicatePairs, groupPairs, pairKey, type DuplicateGroup, type DuplicatePair, type MatchLevel } from '../duplicates';
import { auditToCsv } from '../exporters';
import { initialState, lastUndoable, reducer, type WorkbenchState } from '../store';
import { makeRecord } from './fixtures';

const AT = '2026-12-03T12:00:00.000Z';

const pair = (a: string, b: string, level: MatchLevel, score = level === 'likely' ? 0.95 : 0.8): DuplicatePair => ({
  key: pairKey(a, b),
  a,
  b,
  score,
  level,
  reasons: ['same email'],
});

const group = (pairs: DuplicatePair[]): DuplicateGroup => {
  const recordIds = [...new Set(pairs.flatMap((p) => [p.a, p.b]))].sort();
  return {
    id: recordIds[0],
    recordIds,
    pairs,
    level: pairs.some((p) => p.level === 'likely') ? 'likely' : 'possible',
    bestScore: Math.max(...pairs.map((p) => p.score)),
  };
};

/** Two people, each entered twice; the second copy of Ava has a newer program and a typo in the surname. */
const RECORDS = [
  makeRecord({ id: 'R1', updatedAt: '2026-01-01T00:00:00Z', source: 'Web form' }),
  makeRecord({ id: 'R2', lastName: 'MacDonlad', program: 'Nursing', updatedAt: '2026-11-01T00:00:00Z', source: 'Phone inquiry' }),
  makeRecord({ id: 'R3', firstName: 'Liam', lastName: 'Okafor', email: 'liam@example.ca', phone: '(506) 555-0101', updatedAt: '2026-02-01T00:00:00Z' }),
  makeRecord({ id: 'R4', firstName: 'Liam', lastName: 'Okafor', email: 'liam@example.ca', phone: '', updatedAt: '2026-03-01T00:00:00Z' }),
  makeRecord({ id: 'R5', firstName: 'Noor', lastName: 'Haddad', email: 'noor@example.ca' }),
];

const imported = (records = RECORDS): WorkbenchState =>
  reducer(initialState, { type: 'import', fileName: 'inquiries.csv', records, at: AT });

describe('isLikelyConnected', () => {
  it('is true when likely links reach every record, directly or through a chain', () => {
    expect(isLikelyConnected(group([pair('R1', 'R2', 'likely')]))).toBe(true);
    expect(isLikelyConnected(group([pair('R1', 'R2', 'likely'), pair('R2', 'R3', 'likely'), pair('R1', 'R3', 'possible')]))).toBe(true);
  });

  it('is false when one record is joined only by a possible link', () => {
    expect(isLikelyConnected(group([pair('R1', 'R2', 'likely'), pair('R2', 'R3', 'possible')]))).toBe(false);
    expect(isLikelyConnected(group([pair('R1', 'R2', 'possible')]))).toBe(false);
  });
});

describe('planBatchMerge', () => {
  const ava = group([pair('R1', 'R2', 'likely', 0.97)]);
  const liam = group([pair('R3', 'R4', 'likely', 0.92)]);

  it('offers only likely groups and proposes each merge with the survivorship rules', () => {
    const possible = group([pair('R1', 'R5', 'possible')]);
    const plan = planBatchMerge([ava, liam, possible], RECORDS);

    expect(plan.candidates.map((c) => c.recordIds)).toEqual([['R1', 'R2'], ['R3', 'R4']]);
    expect(plan.candidates[0]).toMatchObject({ groupId: 'R1', keepId: 'R1', bestScore: 0.97, reasons: ['same email'] });
    const program = plan.candidates[0].choices.find((c) => c.field === 'program');
    expect(program).toMatchObject({ value: 'Nursing', fromRecordId: 'R2', rule: 'most recently updated' });
    expect(plan.needsIndividualReview).toEqual([]);
  });

  it('lists the values the newest-wins rule would drop, ignoring last-updated and source', () => {
    const [avaPlan, liamPlan] = planBatchMerge([ava, liam], RECORDS).candidates;
    expect(avaPlan.conflicts).toEqual([
      { field: 'lastName', kept: 'MacDonlad', fromRecordId: 'R2', dropped: ['MacDonald'], agreeing: 1, filled: 2 },
      { field: 'program', kept: 'Nursing', fromRecordId: 'R2', dropped: ['Computer Science'], agreeing: 1, filled: 2 },
    ]);
    // Liam's records only differ in a blank phone (filled from the other record) and the timestamp.
    expect(liamPlan.conflicts).toEqual([]);
  });

  it('holds back a likely group that also has a record joined only by a possible link', () => {
    const chained = group([pair('R1', 'R2', 'likely'), pair('R2', 'R5', 'possible')]);
    const plan = planBatchMerge([chained, liam], RECORDS);
    expect(plan.candidates.map((c) => c.groupId)).toEqual(['R3']);
    expect(plan.needsIndividualReview).toEqual([chained]);
  });

  it('skips a group that refers to a record that no longer exists', () => {
    const stale = group([pair('R1', 'R9', 'likely')]);
    expect(planBatchMerge([stale], RECORDS).candidates).toEqual([]);
  });
});

describe('reducer: mergeBatch', () => {
  const merges = (state: WorkbenchState) =>
    planBatchMerge([group([pair('R1', 'R2', 'likely')]), group([pair('R3', 'R4', 'likely')])], state.records).candidates.map((c) => ({
      recordIds: c.recordIds,
      choices: c.choices,
    }));

  it('merges every group in one audit entry', () => {
    const state = imported();
    const next = reducer(state, { type: 'mergeBatch', merges: merges(state), at: AT });

    expect(next.records.map((r) => r.id)).toEqual(['R1', 'R3', 'R5']);
    expect(next.records[0]).toMatchObject({ program: 'Nursing', source: 'Phone inquiry' });
    expect(next.records[1].phone).toBe('(506) 555-0101');
    expect(next.audit).toHaveLength(2);
    const entry = next.audit[1];
    expect(entry).toMatchObject({
      action: 'batch-merge',
      recordIds: ['R1', 'R2', 'R3', 'R4'],
      summary: 'Merged 2 duplicate groups (4 records → 2): R2 into R1; R4 into R3',
    });
    expect(entry.changes).toContainEqual({ field: 'program', from: 'Computer Science', to: 'Nursing', source: 'R1 ← R2 (most recently updated; low confidence: 1 of 2 records)' });
    expect(entry.changes).toContainEqual({ field: 'updatedAt', from: '2026-02-01T00:00:00Z', to: '2026-03-01T00:00:00Z', source: 'R3 ← R4 (most recently updated)' });
  });

  it('is undone in one step, restoring every merged record', () => {
    const state = imported();
    const next = reducer(state, { type: 'mergeBatch', merges: merges(state), at: AT });
    expect(lastUndoable(next)?.action).toBe('batch-merge');

    const undone = reducer(next, { type: 'undo', at: AT });
    expect(undone.records).toBe(state.records);
    expect(undone.audit.at(-1)).toMatchObject({ action: 'undo', undoes: 2 });
    expect(undone.audit.at(-1)!.summary).toMatch(/; restored R2, R4$/);
    expect(lastUndoable(undone)).toBeUndefined();
  });

  it('is redone in one step after an undo', () => {
    const state = imported();
    const next = reducer(state, { type: 'mergeBatch', merges: merges(state), at: AT });
    const redone = reducer(reducer(next, { type: 'undo', at: AT }), { type: 'redo', at: AT });
    expect(redone.records).toBe(next.records);
    expect(redone.audit.at(-1)).toMatchObject({ action: 'redo', redoes: 2 });
    expect(redone.audit.at(-1)!.summary).toMatch(/; removed R2, R4 again$/);
    expect(redone.audit.at(-1)!.changes).toHaveLength(next.audit[1].changes.length);
  });

  it('changes nothing if any group cannot be merged (all or nothing)', () => {
    const state = imported();
    const [first] = merges(state);
    const missing = { recordIds: ['R5', 'R9'], choices: first.choices };
    expect(reducer(state, { type: 'mergeBatch', merges: [first, missing], at: AT })).toBe(state);
    const overlapping = { recordIds: ['R2', 'R5'], choices: first.choices };
    expect(reducer(state, { type: 'mergeBatch', merges: [first, overlapping], at: AT })).toBe(state);
    expect(reducer(state, { type: 'mergeBatch', merges: [], at: AT })).toBe(state);
  });

  it('writes one audit CSV row per field change, tagged with the merge it belongs to', () => {
    const state = imported();
    const next = reducer(state, { type: 'mergeBatch', merges: merges(state), at: AT });
    const rows = auditToCsv(next.audit).trim().split(/\r?\n/).filter((l) => l.includes('batch-merge'));
    expect(rows).toHaveLength(next.audit[1].changes.length);
    expect(rows.some((r) => r.includes('R1 ← R2 (most recently updated)'))).toBe(true);
  });

  it('merges every likely group in the 454-record demo data', () => {
    const records = generateDemoRecords();
    const state = imported(records);
    const plan = planBatchMerge(groupPairs(findDuplicatePairs(records)), records);
    const merged = plan.candidates.reduce((n, c) => n + c.recordIds.length - 1, 0);
    const next = reducer(state, { type: 'mergeBatch', merges: plan.candidates.map((c) => ({ recordIds: c.recordIds, choices: c.choices })), at: AT });

    expect(plan.candidates.length).toBeGreaterThan(20);
    expect(next.records).toHaveLength(records.length - merged);
    expect(next.audit).toHaveLength(2);
    // What is left are only the groups a person has to decide on.
    expect(groupPairs(findDuplicatePairs(next.records)).every((g) => g.level === 'possible' || !isLikelyConnected(g))).toBe(true);
  });
});

describe('batch-merge summary', () => {
  it('names the first five merges and counts the rest', () => {
    const records = Array.from({ length: 14 }, (_, i) => makeRecord({ id: `R${String(i).padStart(2, '0')}`, email: `p${Math.floor(i / 2)}@example.ca` }));
    const state = imported(records);
    const merges = Array.from({ length: 7 }, (_, g) => {
      const ids = [`R${String(2 * g).padStart(2, '0')}`, `R${String(2 * g + 1).padStart(2, '0')}`];
      return { recordIds: ids, choices: planBatchMerge([group([pair(ids[0], ids[1], 'likely')])], records).candidates[0].choices };
    });
    const entry = reducer(state, { type: 'mergeBatch', merges, at: AT }).audit[1];
    expect(entry.summary).toBe('Merged 7 duplicate groups (14 records → 7): R01 into R00; R03 into R02; R05 into R04; R07 into R06; R09 into R08; and 2 more');
    expect(entry.recordIds).toHaveLength(14);
  });
});
