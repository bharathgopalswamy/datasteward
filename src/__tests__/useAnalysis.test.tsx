import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { analyze, DEFAULT_PROFILE, generateDemoRecords, handleAnalysisRequest, type AnalysisMessage, type ContactRecord } from '../core';
import { useAnalysis, type AnalysisParams } from '../useAnalysis';
import { FakeWorker } from '../test/fakeWorker';

const REFERENCE_DATE = new Date('2026-12-01T00:00:00Z');
const demo = generateDemoRecords();
const NO_PAIRS: string[] = [];

const createWorker = () => new FakeWorker();

function setup(records: ContactRecord[], threshold = 100) {
  FakeWorker.all = [];
  const initial: AnalysisParams = { records, dismissedPairs: NO_PAIRS, profile: DEFAULT_PROFILE, referenceDate: REFERENCE_DATE };
  const hook = renderHook((params: AnalysisParams | null) => useAnalysis(params, { threshold, createWorker }), {
    initialProps: initial,
  });
  return { ...hook, initial };
}

describe('useAnalysis', () => {
  it('analyses small files on the main thread, without a worker', () => {
    const { result } = setup(demo.slice(0, 50));
    expect(FakeWorker.all).toHaveLength(0);
    expect(result.current.pending).toBe(false);
    expect(result.current.offMainThread).toBe(false);
    expect(result.current.result?.report.totalRecords).toBe(50);
  });

  it('computes nothing for null', () => {
    const { result } = renderHook(() => useAnalysis(null, { createWorker }));
    expect(result.current).toEqual({ result: null, pending: false, progress: null, offMainThread: false, workerError: null });
  });

  it('sends large files to a worker, shows progress, then the same result as the main thread', () => {
    const { result } = setup(demo);
    expect(FakeWorker.all).toHaveLength(1);
    expect(result.current).toMatchObject({ pending: true, result: null, offMainThread: true, progress: { percent: 0 } });

    const worker = FakeWorker.all[0];
    worker.finish(3);
    expect(result.current.pending).toBe(true);
    expect(result.current.progress!.percent).toBeGreaterThan(0);

    worker.finish();
    expect(result.current.pending).toBe(false);
    expect(result.current.progress).toBeNull();
    const expected = analyze({ records: demo, dismissedPairs: [], profile: DEFAULT_PROFILE, referenceDate: REFERENCE_DATE.toISOString() });
    expect(result.current.result).toEqual(expected);
    expect(worker.terminated).toBe(true);
  });

  it('cancels a run when the records change, and never shows its late result', () => {
    const { result, rerender, initial } = setup(demo);
    const first = FakeWorker.all[0];

    const fewer = demo.slice(0, 200);
    rerender({ ...initial, records: fewer });
    expect(first.terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);

    // Even if the old worker answered anyway, its answer is for another request id.
    const late = { ...first.request!, input: { ...first.request!.input } };
    const messages: AnalysisMessage[] = [];
    handleAnalysisRequest(late, (m) => messages.push(m));
    FakeWorker.all[1].send(messages.at(-1)!);
    expect(result.current.pending).toBe(true);

    FakeWorker.all[1].finish();
    expect(result.current.result?.report.totalRecords).toBe(200);
  });

  it('stops the worker when the component unmounts', () => {
    const { unmount } = setup(demo);
    unmount();
    expect(FakeWorker.all[0].terminated).toBe(true);
  });

  it('falls back to the main thread if the worker fails to start', () => {
    const { result } = setup(demo);
    FakeWorker.all[0].fail('blocked by policy');
    expect(result.current.workerError).toBe('blocked by policy');
    expect(result.current.offMainThread).toBe(false);
    expect(result.current.pending).toBe(false);
    expect(result.current.result?.report.totalRecords).toBe(demo.length);
  });

  it('falls back to the main thread if the worker reports an error', () => {
    const { result } = setup(demo);
    const worker = FakeWorker.all[0];
    worker.send({ id: worker.request!.id, type: 'error', message: 'out of memory' });
    expect(result.current.workerError).toBe('out of memory');
    expect(result.current.result?.report.totalRecords).toBe(demo.length);
  });
});

