import { auditToCsv, recordsToCsv, type AuditEntry, type ContactRecord, type QualityReport } from '../core';
import { downloadText } from '../download';

interface Props {
  fileName: string;
  records: ContactRecord[];
  originalCount: number;
  audit: AuditEntry[];
  report: QualityReport;
  initialScore: number;
}

export function ExportPanel({ fileName, records, originalCount, audit, report, initialScore }: Props) {
  const base = fileName.replace(/\.csv$/i, '').replace(/[^A-Za-z0-9_-]/g, '_') || 'export';
  const merges = audit.filter((a) => a.action === 'merge').length;
  const fixes = audit.filter((a) => a.action === 'auto-fix').reduce((n, a) => n + a.changes.length, 0);
  const edits = audit.filter((a) => a.action === 'edit').length;

  return (
    <div className="grid-2">
      <section className="panel">
        <h3>Download</h3>
        <div className="stack">
          <button type="button" className="btn btn-primary" onClick={() => downloadText(recordsToCsv(records), `${base}-clean.csv`)}>
            Cleaned records (CSV, {records.length} rows)
          </button>
          <button type="button" className="btn" onClick={() => downloadText(auditToCsv(audit), `${base}-audit.csv`)}>
            Audit log (CSV, one row per change)
          </button>
        </div>
        <p className="small muted">CSV cells that start with = + - or @ are prefixed with an apostrophe so a spreadsheet cannot run them as formulas.</p>
      </section>

      <section className="panel">
        <h3>Session summary</h3>
        <dl className="summary">
          <dt>Records imported</dt>
          <dd>{originalCount}</dd>
          <dt>Records now</dt>
          <dd>{records.length}</dd>
          <dt>Duplicate merges</dt>
          <dd>{merges}</dd>
          <dt>Formatting fixes</dt>
          <dd>{fixes}</dd>
          <dt>Manual edits</dt>
          <dd>{edits}</dd>
          <dt>Average quality score</dt>
          <dd>
            {initialScore} → {report.averageScore}
          </dd>
          <dt>Records with errors</dt>
          <dd>{report.recordsWithErrors}</dd>
        </dl>
      </section>
    </div>
  );
}
