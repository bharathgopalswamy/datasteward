import type { AuditEntry } from '../core';

const LABELS: Record<AuditEntry['action'], string> = {
  import: 'Import',
  'auto-fix': 'Safe fixes',
  merge: 'Merge',
  'batch-merge': 'Batch merge',
  'dismiss-duplicate': 'Not a duplicate',
  edit: 'Manual edit',
  profile: 'Rule profile',
  undo: 'Undo',
};

export function AuditPanel({ audit }: { audit: AuditEntry[] }) {
  // Entries are never edited or removed; an undo adds a new entry pointing at the one it reversed.
  const undoneBy = new Map(audit.filter((e) => e.undoes !== undefined).map((e) => [e.undoes!, e.id]));
  return (
    <section className="panel">
      <h3>Audit log</h3>
      <p className="muted">Every change since import, newest first. Undoing a change adds a new entry; nothing is removed. Download it from the Export tab.</p>
      <ol className="audit">
        {[...audit].reverse().map((entry) => (
          <li key={entry.id} className={undoneBy.has(entry.id) ? 'undone' : undefined}>
            <div className="audit-head">
              <span className="muted mono">#{entry.id}</span>
              <span className="badge">{LABELS[entry.action]}</span>
              <strong>{entry.summary}</strong>
              {undoneBy.has(entry.id) && <span className="badge badge-warning badge-plain">Undone by #{undoneBy.get(entry.id)}</span>}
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
            {entry.settings && entry.settings.length > 0 && (
              <details>
                <summary>{entry.settings.length} setting changes</summary>
                <table className="table small">
                  <thead>
                    <tr>
                      <th scope="col">Setting</th>
                      <th scope="col">From</th>
                      <th scope="col">To</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entry.settings.map((c) => (
                      <tr key={c.setting}>
                        <td>{c.setting}</td>
                        <td className="mono">{c.from}</td>
                        <td className="mono">{c.to}</td>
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
