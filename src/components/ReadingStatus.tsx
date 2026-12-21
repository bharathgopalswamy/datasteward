import type { ReadingStatus as Status } from '../useCsvImport';

interface Props {
  status: Status;
  onCancel: () => void;
}

const MB = 1024 * 1024;
const mb = (bytes: number) => (bytes / MB).toLocaleString('en-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Shown on the import screen while a file is being read. */
export function ReadingStatus({ status, onCancel }: Props) {
  const { fileName, progress } = status;
  const percent = progress?.percent ?? 0;
  return (
    <section className="reading-status" aria-label="Reading file">
      <div className="reading-head">
        <strong>
          Reading <span className="mono">{fileName}</span>…
        </strong>
        <button type="button" className="btn btn-small" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <div className="analysis-bar">
        <progress max={100} value={percent} aria-label="Reading progress" />
        <span className="mono">{percent}%</span>
      </div>
      <p className="small muted" role="status">
        {progress
          ? `${mb(progress.bytesRead)} of ${mb(progress.totalBytes)} MB · ${progress.rows.toLocaleString('en-CA')} rows so far`
          : 'Starting…'}
        {status.offMainThread && ' · read in the background, so the page stays responsive'}
      </p>
    </section>
  );
}
