import { findDuplicatePairs, groupPairs, type DuplicateGroup } from './duplicates';
import type { RuleProfile } from './profile';
import { buildQualityReport, type QualityReport } from './quality';
import { validateAll } from './rules';
import type { ContactRecord, Issue } from './types';

/**
 * Everything the dashboard needs, computed in one place so it can run either
 * on the main thread (small files) or in a Web Worker (large files).
 * All inputs and outputs are plain data, so they can be posted to a worker
 * (structured clone): the reference date travels as an ISO string.
 */
export interface AnalysisInput {
  records: ContactRecord[];
  /**
   * The records as imported, to score "since import" with the current profile.
   * Leave it out when it is not needed (the rule preview): the starting score is then the current one.
   */
  original?: ContactRecord[];
  dismissedPairs: readonly string[];
  profile: RuleProfile;
  referenceDate: string;
}

export interface AnalysisResult {
  issues: Issue[];
  report: QualityReport;
  initialScore: number;
  groups: DuplicateGroup[];
}

export type AnalysisStage = 'validate' | 'baseline' | 'duplicates' | 'done';

export interface AnalysisProgress {
  stage: AnalysisStage;
  /** Plain-language description of the current step, shown to the person. */
  label: string;
  /** 0–100. Never goes down during one run. */
  percent: number;
}

const STAGE_LABELS: Record<AnalysisStage, string> = {
  validate: 'Checking records against the rules',
  baseline: 'Scoring the file as imported',
  duplicates: 'Comparing records for duplicates',
  done: 'Done',
};

/**
 * Rough share of the work per step, measured on generated files of 10,000–28,000
 * rows: duplicate detection takes most of the time, validation a little.
 */
const STAGE_RANGE: Record<Exclude<AnalysisStage, 'done'>, [number, number]> = {
  validate: [0, 10],
  baseline: [10, 15],
  duplicates: [15, 99], // 100 is kept for 'done'
};

export function analyze(input: AnalysisInput, onProgress?: (progress: AnalysisProgress) => void): AnalysisResult {
  const referenceDate = new Date(input.referenceDate);
  if (Number.isNaN(referenceDate.getTime())) throw new Error(`Invalid reference date: ${input.referenceDate}`);

  let last = -1;
  const report = (stage: AnalysisStage, fraction = 0) => {
    if (!onProgress) return;
    const percent =
      stage === 'done' ? 100 : Math.floor(STAGE_RANGE[stage][0] + (STAGE_RANGE[stage][1] - STAGE_RANGE[stage][0]) * fraction);
    // Only report whole-percent changes: posting thousands of messages would slow the worker down.
    if (percent <= last) return;
    last = percent;
    onProgress({ stage, label: STAGE_LABELS[stage], percent });
  };

  report('validate');
  const issues = validateAll(input.records, referenceDate, input.profile);
  const quality = buildQualityReport(input.records, issues);

  report('baseline');
  const initialScore = input.original
    ? buildQualityReport(input.original, validateAll(input.original, referenceDate, input.profile)).averageScore
    : quality.averageScore;

  report('duplicates');
  const pairs = findDuplicatePairs(input.records, new Set(input.dismissedPairs), input.profile, (done, total) =>
    report('duplicates', total ? done / total : 1)
  );
  const groups = groupPairs(pairs);

  report('done');
  return { issues, report: quality, initialScore, groups };
}

/* ---------- Worker protocol ---------- */

export interface AnalysisRequest {
  /** Increases with every request, so an answer to an older request can be recognised and ignored. */
  id: number;
  input: AnalysisInput;
}

export type AnalysisMessage =
  | { id: number; type: 'progress'; progress: AnalysisProgress }
  | { id: number; type: 'result'; result: AnalysisResult }
  | { id: number; type: 'error'; message: string };

/**
 * What the worker does with one request. Kept here (not in the worker file) so
 * tests can run exactly the same code without a real worker.
 */
export function handleAnalysisRequest(request: AnalysisRequest, post: (message: AnalysisMessage) => void): void {
  const { id } = request;
  try {
    const result = analyze(request.input, (progress) => post({ id, type: 'progress', progress }));
    post({ id, type: 'result', result });
  } catch (e) {
    post({ id, type: 'error', message: e instanceof Error ? e.message : 'The analysis failed.' });
  }
}
