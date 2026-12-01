import { useMemo, useState } from 'react';
import { FIELD_LABELS, RULES, type ContactField, type ContactRecord, type Issue } from '../core';

interface Props {
  records: ContactRecord[];
  issues: Issue[];
  rule: string;
  onRuleChange: (rule: string) => void;
  onEdit: (recordId: string, field: ContactField, value: string) => void;
}

const PAGE_SIZE = 50;

export function IssuesPanel({ records, issues, rule, onRuleChange, onEdit }: Props) {
  const [severity, setSeverity] = useState<'all' | 'error' | 'warning'>('all');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const byId = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);

  const filtered = issues.filter((i) => (rule === 'all' || i.rule === rule) && (severity === 'all' || i.severity === severity));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const rulesPresent = [...new Set(issues.map((i) => i.rule))];

  return (
    <section className="panel">
      <div className="toolbar">
        <h3>{filtered.length} issues</h3>
        <label>
          Rule{' '}
          <select value={rule} onChange={(e) => { onRuleChange(e.target.value); setPage(0); }}>
            <option value="all">All rules</option>
            {rulesPresent.map((r) => (
              <option key={r} value={r}>{RULES[r]}</option>
            ))}
          </select>
        </label>
        <label>
          Severity{' '}
          <select value={severity} onChange={(e) => { setSeverity(e.target.value as typeof severity); setPage(0); }}>
            <option value="all">All</option>
            <option value="error">Errors</option>
            <option value="warning">Warnings</option>
          </select>
        </label>
      </div>

      {filtered.length === 0 ? (
        <p className="muted">Nothing to show for this filter.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Record</th>
                <th scope="col">Name</th>
                <th scope="col">Field</th>
                <th scope="col">Current value</th>
                <th scope="col">Problem</th>
                <th scope="col">Suggested fix</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((issue) => {
                const record = byId.get(issue.recordId)!;
                const key = `${issue.recordId}:${issue.field}:${issue.rule}`;
                const isEditing = editing?.key === key;
                return (
                  <tr key={key}>
                    <td className="mono">{issue.recordId}</td>
                    <td>{`${record.firstName} ${record.lastName}`.trim() || <em className="muted">no name</em>}</td>
                    <td>{FIELD_LABELS[issue.field]}</td>
                    <td className="mono">
                      {isEditing ? (
                        <input
                          aria-label={`New ${FIELD_LABELS[issue.field]} for ${issue.recordId}`}
                          value={editing.value}
                          autoFocus
                          onChange={(e) => setEditing({ key, value: e.target.value })}
                        />
                      ) : (
                        <span className="value">{record[issue.field] || <em className="muted">empty</em>}</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge badge-${issue.severity}`}>{issue.severity}</span> {issue.message}
                    </td>
                    <td className="mono">{issue.suggestedValue ?? <span className="muted">needs a person</span>}</td>
                    <td className="actions">
                      {isEditing ? (
                        <>
                          <button type="button" className="btn btn-small btn-primary" onClick={() => { onEdit(issue.recordId, issue.field, editing.value); setEditing(null); }}>
                            Save
                          </button>
                          <button type="button" className="btn btn-small" onClick={() => setEditing(null)}>Cancel</button>
                        </>
                      ) : (
                        <button type="button" className="btn btn-small" onClick={() => setEditing({ key, value: issue.suggestedValue ?? record[issue.field] })}>
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="pager">
          <button type="button" className="btn btn-small" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
          <span>Page {current + 1} of {pages}</span>
          <button type="button" className="btn btn-small" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
        </div>
      )}
    </section>
  );
}
