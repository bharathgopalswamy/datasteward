import { FIELD_LABELS, type QualityReport } from '../core';

interface Props {
  report: QualityReport;
  initialScore: number;
  duplicateGroups: number;
  likelyGroups: number;
  profileName: string;
  onApplyFixes: () => void;
  onOpen: (tab: 'issues' | 'duplicates' | 'rules', rule?: string) => void;
}

export function OverviewPanel({ report, initialScore, duplicateGroups, likelyGroups, profileName, onApplyFixes, onOpen }: Props) {
  const change = report.averageScore - initialScore;
  return (
    <div className="stack">
      <div className="stats">
        <Stat label="Records" value={report.totalRecords.toLocaleString()} />
        <Stat
          label="Average quality score"
          value={`${report.averageScore}/100`}
          note={change !== 0 ? `${change > 0 ? '+' : ''}${change} since import` : 'at import'}
        />
        <Stat label="Clean records" value={`${report.cleanRecords}`} note={pct(report.cleanRecords, report.totalRecords)} />
        <Stat label="Records with errors" value={`${report.recordsWithErrors}`} tone={report.recordsWithErrors ? 'bad' : 'good'} />
        <Stat label="Duplicate groups" value={`${duplicateGroups}`} note={`${likelyGroups} likely`} tone={duplicateGroups ? 'warn' : 'good'} />
      </div>

      <div className="panel callout">
        <div>
          <h3>{report.fixableCount ? `${report.fixableCount} issues can be fixed automatically` : 'No automatic fixes left'}</h3>
          <p className="muted">
            Safe fixes only change formatting: capitalisation, spaces, phone and postal-code format, province codes and
            unambiguous dates. Each change is written to the audit log.
          </p>
        </div>
        <button type="button" className="btn btn-primary" disabled={!report.fixableCount} onClick={onApplyFixes}>
          Apply {report.fixableCount} safe fixes
        </button>
      </div>

      <div className="grid-2">
        <section className="panel">
          <div className="toolbar">
            <h3>Issues by rule</h3>
            <span className="small muted">
              Profile: {profileName} ·{' '}
              <button type="button" className="link" onClick={() => onOpen('rules')}>
                Change rules
              </button>
            </span>
          </div>
          {report.byRule.length === 0 ? (
            <p className="muted">No issues found.</p>
          ) : (
            <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Severity</th>
                  <th scope="col" className="num">Count</th>
                  <th scope="col" className="num">Auto-fixable</th>
                </tr>
              </thead>
              <tbody>
                {report.byRule.map((r) => (
                  <tr key={r.rule}>
                    <td>
                      <button type="button" className="link" onClick={() => onOpen('issues', r.rule)}>
                        {r.description}
                      </button>
                    </td>
                    <td>
                      <span className={`badge badge-${r.severity}`}>{r.severity}</span>
                    </td>
                    <td className="num">{r.count}</td>
                    <td className="num">{r.fixable || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>

        <section className="panel">
          <h3>Field completeness</h3>
          <ul className="bars">
            {report.completeness.map((c) => (
              <li key={c.field}>
                <span>{FIELD_LABELS[c.field]}</span>
                <span className="bar" aria-hidden="true">
                  <span style={{ width: `${c.percent}%` }} />
                </span>
                <span className="num">{c.percent}%</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {duplicateGroups > 0 && (
        <p>
          <button type="button" className="link" onClick={() => onOpen('duplicates')}>
            Review {duplicateGroups} possible duplicate groups →
          </button>
        </p>
      )}
    </div>
  );
}

const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '');

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}
