import type { AuditEntry } from '../core';

const LABELS: Record<AuditEntry['action'], string> = {
  import: 'Import',
  'auto-fix': 'Safe fixes',
  merge: 'Merge',
  'dismiss-duplicate': 'Not a duplicate',
  edit: 'Manual edit',
};

export function AuditPanel({ audit }: { audit: AuditEntry[] }) {
  return (
    <section className="panel">
      <h3>Audit log</h3>
      <p className="muted">Every change since import, newest first. Download it from the Export tab.</p>
      <ol className="audit">
        {[...audit].reverse().map((entry) => (
          <li key={entry.id}>
            <div className="audit-head">
              <span className="badge">{LABELS[entry.action]}</span>
              <strong>{entry.summary}</strong>
              <time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
            </div>
            {entry.changes.length > 0 && (
              <details>
                <summary>{entry.changes.length} field changes</summary>
                <table className="table small">
                  <thead>
                    <tr>
                      <th scope="col">Field</th>
                      <th scope="col">From</th>
                      <th scope="col">To</th>
                      <th scope="col">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entry.changes.map((c, i) => (
                      <tr key={i}>
                        <td>{c.field}</td>
                        <td className="mono">{c.from || '—'}</td>
                        <td className="mono">{c.to || '—'}</td>
                        <td className="muted">{c.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
