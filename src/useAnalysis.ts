import { useEffect, useMemo, useState } from 'react';
import {
  analyze,
  type AnalysisInput,
  type AnalysisMessage,
  type AnalysisProgress,
  type AnalysisRequest,
  type AnalysisResult,
  type ContactRecord,
  type RuleProfile,
} from './core';

/**
 * Files with at least this many rows are analysed in a Web Worker.
 * Below it the work takes well under a second, and running it directly keeps
 * the page simple (no loading state). On generated test files duplicate
 * detection alone took about 0.9 s at 11,000 rows and 3.9 s at 28,000 rows
 * (Node 22), which is long enough to freeze a page.
 */
export const WORKER_THRESHOLD = 10_000;

/** The parts of a Worker this hook uses, so tests can pass a fake one. */
export interface AnalysisWorker {
  postMessage(request: AnalysisRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<AnalysisMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export interface AnalysisOptions {
  /** Row count from which the worker is used. */
  threshold?: number;
  /**
   * Creates a worker. Left undefined where workers don't exist (tests in jsdom):
   * everything then runs on the main thread, exactly as for small files.
   */
  createWorker?: () => AnalysisWorker;
}

export interface AnalysisParams {
  records: ContactRecord[];
  original?: ContactRecord[];
  dismissedPairs: readonly string[];
  profile: RuleProfile;
  referenceDate: Date;
}

export interface AnalysisState {
  /** Result for the current input. Null while a background run is still working on it. */
  result: AnalysisResult | null;
  /** True while the result does not match the current input yet. */
  pending: boolean;
  /** How far the background run has got (null when nothing is running). */
  progress: AnalysisProgress | null;
  offMainThread: boolean;
  /** Set when the worker failed; the analysis then falls back to the main thread. */
  workerError: string | null;
}

const defaultCreateWorker: (() => AnalysisWorker) | undefined =
  typeof Worker === 'undefined'
    ? undefined
    : () => new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' }) as AnalysisWorker;

const STARTING: AnalysisProgress = { stage: 'validate', label: 'Starting', percent: 0 };

let nextRequestId = 1;

interface Run {
  input: AnalysisInput;
  progress: AnalysisProgress;
  result?: AnalysisResult;
}

/**
 * Validation, quality report and duplicate groups for a set of records.
 *
 * Small files are analysed synchronously. Large files go to a Web Worker;
 * when the input changes while a run is in progress (an undo, another merge),
 * that worker is terminated and a new one starts, so an out-of-date result
 * can never be shown. Pass null to compute nothing.
 */
export function useAnalysis(params: AnalysisParams | null, options: AnalysisOptions = {}): AnalysisState {
  const { threshold = WORKER_THRESHOLD, createWorker = defaultCreateWorker } = options;
  const records = params?.records;
  const original = params?.original;
  const dismissedPairs = params?.dismissedPairs;
  const profile = params?.profile;
  const referenceDate = params?.referenceDate;

  const input = useMemo<AnalysisInput | null>(
    () =>
      records && dismissedPairs && profile && referenceDate
        ? { records, original, dismissedPairs, profile, referenceDate: referenceDate.toISOString() }
        : null,
    [records, original, dismissedPairs, profile, referenceDate]
  );

  const [workerError, setWorkerError] = useState<string | null>(null);
  const size = Math.max(records?.length ?? 0, original?.length ?? 0);
  const inWorker = !!input && !!createWorker && !workerError && size >= threshold;

  const syncResult = useMemo(() => (input && !inWorker ? analyze(input) : null), [input, inWorker]);
  const [run, setRun] = useState<Run | null>(null);

  useEffect(() => {
    if (!inWorker || !input || !createWorker) return;
    const worker = createWorker();
    const id = nextRequestId++;
    worker.onmessage = ({ data: message }) => {
      if (message.id !== id) return; // an answer to an older request
      if (message.type === 'progress') {
        setRun({ input, progress: message.progress });
      } else if (message.type === 'result') {
        setRun({ input, progress: { stage: 'done', label: 'Done', percent: 100 }, result: message.result });
        worker.terminate();
      } else {
        setWorkerError(message.message);
        worker.terminate();
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      setWorkerError(event.message || 'The background worker could not be started.');
      worker.terminate();
    };
    worker.postMessage({ id, input });
    // Input changed or the component unmounted: stop the run. Terminating is
    // what makes cancelling cheap, the worker does not need to check a flag.
    return () => worker.terminate();
  }, [input, inWorker, createWorker]);

  if (!input) return { result: null, pending: false, progress: null, offMainThread: false, workerError };
  if (!inWorker) return { result: syncResult, pending: false, progress: null, offMainThread: false, workerError };

  const current = run?.input === input ? run : null;
  const result = current?.result ?? null;
  return {
    result,
    pending: !result,
    progress: result ? null : (current?.progress ?? STARTING),
    offMainThread: true,
    workerError,
  };
}
