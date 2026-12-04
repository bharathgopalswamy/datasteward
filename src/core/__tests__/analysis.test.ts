import { describe, expect, it } from 'vitest';
import {
  analyze,
  buildQualityReport,
  compareIds,
  DEFAULT_PROFILE,
  findDuplicatePairs,
  generateDemoRecords,
  groupPairs,
  handleAnalysisRequest,
  pairKey,
  planBatchMerge,
  reducer,
  initialState,
  survivorId,
  validateAll,
  type AnalysisInput,
  type AnalysisMessage,
  type AnalysisProgress,
  type ContactRecord,
} from '..';
import { makeRecord, REFERENCE_DATE } from './fixtures';

const demo = generateDemoRecords();
const input = (overrides: Partial<AnalysisInput> = {}): AnalysisInput => ({
  records: demo,
  dismissedPairs: [],
  profile: DEFAULT_PROFILE,
  referenceDate: REFERENCE_DATE.toISOString(),
  ...overrides,
});

describe('analyze', () => {
  it('gives the same answers as calling each step directly', () => {
    const result = analyze(input());
    const issues = validateAll(demo, REFERENCE_DATE);
    expect(result.issues).toEqual(issues);
    expect(result.report).toEqual(buildQualityReport(demo, issues));
    expect(result.groups).toEqual(groupPairs(findDuplicatePairs(demo)));
  });

  it('scores the imported file separately when the original is given', () => {
    const imported = [makeRecord({ email: 'ava at example' })];
    const fixed = [makeRecord()];
    const result = analyze(input({ records: fixed, original: imported }));
    expect(result.initialScore).toBe(buildQualityReport(imported, validateAll(imported, REFERENCE_DATE)).averageScore);
    expect(result.initialScore).toBeLessThan(result.report.averageScore);
  });

  it('uses the current score as the starting score when no original is given', () => {
    const result = analyze(input());
    expect(result.initialScore).toBe(result.report.averageScore);
  });

  it('leaves out pairs a reviewer dismissed', () => {
    const first = analyze(input()).groups[0].pairs[0];
    const again = analyze(input({ dismissedPairs: [pairKey(first.a, first.b)] }));
    expect(again.groups.flatMap((g) => g.pairs).some((p) => p.key === first.key)).toBe(false);
  });

  it('reports progress in order, only going up, ending at 100', () => {
    const seen: AnalysisProgress[] = [];
    analyze(input(), (p) => seen.push(p));
    const percents = seen.map((p) => p.percent);
    expect(percents[0]).toBe(0);
    expect(percents.at(-1)).toBe(100);
    expect(percents.every((p, i) => i === 0 || p > percents[i - 1])).toBe(true);
    expect([...new Set(seen.map((p) => p.stage))]).toEqual(['validate', 'baseline', 'duplicates', 'done']);
    expect(seen.find((p) => p.stage === 'duplicates')?.label).toBe('Comparing records for duplicates');
  });

  it('survives a structured clone (what posting to a worker does)', () => {
    const result = analyze(input());
    const copy = structuredClone(result);
    expect(copy).toEqual(result);
    expect(copy.report.scores).toBeInstanceOf(Map);
  });

  it('rejects an invalid reference date', () => {
    expect(() => analyze(input({ referenceDate: 'not a date' }))).toThrow('Invalid reference date');
  });
});

describe('findDuplicatePairs progress', () => {
  it('ends with done === total', () => {
    const calls: [number, number][] = [];
    findDuplicatePairs(demo, new Set(), DEFAULT_PROFILE, (done, total) => calls.push([done, total]));
    const [done, total] = calls.at(-1)!;
    expect(total).toBeGreaterThan(0);
    expect(done).toBe(total);
    expect(calls.every(([d, t]) => d <= t)).toBe(true);
  });

  it('reports 0 of 0 when there is nothing to compare', () => {
    const calls: [number, number][] = [];
    findDuplicatePairs([makeRecord()], new Set(), DEFAULT_PROFILE, (done, total) => calls.push([done, total]));
    expect(calls).toEqual([[0, 0]]);
  });
});

describe('handleAnalysisRequest (the worker side)', () => {
  it('posts progress, then the result, all tagged with the request id', () => {
    const messages: AnalysisMessage[] = [];
    handleAnalysisRequest({ id: 7, input: input() }, (m) => messages.push(m));
    expect(messages.every((m) => m.id === 7)).toBe(true);
    expect(messages.slice(0, -1).every((m) => m.type === 'progress')).toBe(true);
    const last = messages.at(-1)!;
    expect(last.type).toBe('result');
    if (last.type === 'result') expect(last.result.groups.length).toBeGreaterThan(0);
  });

  it('posts an error message instead of throwing', () => {
    const messages: AnalysisMessage[] = [];
    handleAnalysisRequest({ id: 3, input: input({ referenceDate: 'nope' }) }, (m) => messages.push(m));
    expect(messages).toEqual([{ id: 3, type: 'error', message: 'Invalid reference date: nope' }]);
  });
});

describe('record IDs past R9999', () => {
  it('orders IDs by number, not as text', () => {
    expect(['R10000', 'R9999', 'R0002'].sort(compareIds)).toEqual(['R0002', 'R9999', 'R10000']);
    expect(compareIds('R0001', 'R0001')).toBe(0);
  });

  it('keeps the first-imported record when a merge spans row 9,999 and row 10,000', () => {
    expect(survivorId(['R10000', 'R9999'])).toBe('R9999');

    const older = makeRecord({ id: 'R9999' });
    const newer = makeRecord({ id: 'R10000', updatedAt: '2026-11-01T10:00:00Z' });
    let state = reducer(initialState, { type: 'import', fileName: 'big.csv', records: [older, newer], at: 't0' });
    const [group] = groupPairs(findDuplicatePairs(state.records));
    expect(group.recordIds).toEqual(['R9999', 'R10000']);

    const [merge] = planBatchMerge([group], state.records).candidates;
    expect(merge.keepId).toBe('R9999');
    state = reducer(state, { type: 'mergeBatch', merges: [{ recordIds: merge.recordIds, choices: merge.choices }], at: 't1' });
    expect(state.records.map((r: ContactRecord) => r.id)).toEqual(['R9999']);
  });
});
