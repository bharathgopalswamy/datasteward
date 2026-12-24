import { useState } from 'react';
import { FIELD_LABELS, type BatchPlan, type ContactRecord } from '../core';

interface Props {
  plan: BatchPlan;
  byId: Map<string, ContactRecord>;
  onConfirm: (groupIds: string[]) => void;
  onCancel: () => void;
}

/**
 * Review step for "merge all likely groups": every group is listed with the
 * values the survivorship rules would drop, and the reviewer unticks anything
 * that needs a closer look before confirming. Nothing changes until confirm.
 */
export function BatchMergeReview({ plan, byId, onConfirm, onCancel }: Props) {
  const { candidates, needsIndividualReview } = plan;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(candidates.map((c) => c.groupId)));
  const withConflicts = candidates.filter((c) => c.conflicts.length > 0);
  const lowConfidence = candidates.filter((c) => c.confidence.overall === 'low');
  const records = candidates.filter((c) => selected.has(c.groupId)).reduce((n, c) => n + c.recordIds.length, 0);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const name = (id: string) => {
    const r = byId.get(id);
    return r ? `${r.firstName} ${r.lastName}`.trim() || id : id;
  };

  return (
    <section className="panel batch" aria-label="Review likely merges">
      <div className="merge-head">
        <div>
          <h3>Merge {candidates.length} likely groups</h3>
          <p className="muted">
            Each group is merged with the same rules as the merge editor. Where the records disagree, the newest value is kept; those
            values are listed so you can check them, with how many records back the kept value. Low confidence means the newest
            value won on its own. Untick any group you want to review on its own. The batch is one audit entry and one undo step.
          </p>
        </div>
      </div>

      {needsIndividualReview.length > 0 && (
        <p className="alert">
          {needsIndividualReview.length} likely group{needsIndividualReview.length === 1 ? '' : 's'} also contain{needsIndividualReview.length === 1 ? 's' : ''} a
          record joined only by a weaker "possible" match ({needsIndividualReview.map((g) => g.recordIds.join(', ')).join('; ')}). Merge{' '}
          {needsIndividualReview.length === 1 ? 'it' : 'them'} one at a time.
        </p>
      )}

      <div className="toolbar">
        <span>
          <strong>{selected.size}</strong> of {candidates.length} groups selected · {withConflicts.length} with values to check ·{' '}
          {lowConfidence.length} low confidence
        </span>
        <button type="button" className="btn btn-small" onClick={() => setSelected(new Set(candidates.map((c) => c.groupId)))}>
          Select all
        </button>
        <button type="button" className="btn btn-small" onClick={() => setSelected(new Set())}>
          Select none
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={withConflicts.length === 0}
          onClick={() => setSelected(new Set(candidates.filter((c) => c.conflicts.length === 0).map((c) => c.groupId)))}
        >
          Untick groups with values to check
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={lowConfidence.length === 0}
          onClick={() => setSelected((current) => new Set([...current].filter((id) => !lowConfidence.some((c) => c.groupId === id))))}
        >
          Untick low-confidence groups
        </button>
      </div>

      <div className="table-wrap batch-list">
        <table className="table small">
          <thead>
            <tr>
              <th scope="col">Merge</th>
              <th scope="col">Records</th>
              <th scope="col">Match</th>
              <th scope="col">Confidence</th>
              <th scope="col">Values to check</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((c) => (
              <tr key={c.groupId} className={c.conflicts.length ? 'differs' : ''}>
                <td>
                  <input
                    type="checkbox"
                    checked={selected.has(c.groupId)}
                    onChange={() => toggle(c.groupId)}
                    aria-label={`Include ${c.recordIds.join(', ')}`}
                  />
                </td>
                <td>
                  <strong>{name(c.keepId)}</strong>
                  <small className="block muted mono">
                    {c.recordIds.filter((id) => id !== c.keepId).join(', ')} → {c.keepId}
                  </small>
                </td>
                <td>
                  <span className="badge badge-likely">{Math.round(c.bestScore * 100)}%</span>
                </td>
                <td>
                  <span className={`badge badge-plain conf-${c.confidence.overall}`}>{c.confidence.overall}</span>
                </td>
                <td>
                  {c.conflicts.length === 0 ? (
                    <span className="muted">None</span>
                  ) : (
                    <ul className="conflicts">
                      {c.conflicts.map((k) => {
                        const hint = c.confidence.fields.find((f) => f.field === k.field)?.hint;
                        return (
                          <li key={k.field}>
                            {FIELD_LABELS[k.field]}: keeps <span className="mono">{k.kept}</span>{' '}
                            <span className="muted">
                              ({k.fromRecordId}, newest; {k.agreeing} of {k.filled} records), drops <span className="mono">{k.dropped.join(', ')}</span>
                            </span>
                            {hint && <span className="block conf-hint small">{hint}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="merge-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={selected.size === 0}
          onClick={() => onConfirm(candidates.filter((c) => selected.has(c.groupId)).map((c) => c.groupId))}
        >
          Merge {selected.size} group{selected.size === 1 ? '' : 's'} ({records} records)
        </button>
      </div>
    </section>
  );
}
