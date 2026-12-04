import type { AnalysisProgress } from '../core';

interface Props {
  progress: AnalysisProgress;
  records: number;
}

/** Shown in place of results while a large file is analysed in the background. */
export function AnalysisStatus({ progress, records }: Props) {
  return (
    <section className="panel analysis-status" aria-label="Analysis in progress">
      <h3>Analysing {records.toLocaleString('en-CA')} records…</h3>
      <p className="muted" role="status">
        {progress.label}.
      </p>
      <div className="analysis-bar">
        <progress max={100} value={progress.percent} aria-label="Analysis progress" />
        <span className="mono">{progress.percent}%</span>
      </div>
      <p className="small muted">
        Large files are checked in the background, so the page stays responsive: you can open the audit log or undo the
        last change while this runs. Results appear here when it finishes.
      </p>
    </section>
  );
}
