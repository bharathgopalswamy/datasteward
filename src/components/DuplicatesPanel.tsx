import { useMemo, useState } from 'react';
import {
  CONTACT_FIELDS,
  FIELD_LABELS,
  mergeConfidence,
  planBatchMerge,
  proposeMerge,
  survivorId,
  type ContactRecord,
  type DuplicateGroup,
  type FieldChoice,
  type FieldConfidence,
} from '../core';
import { BatchMergeReview } from './BatchMergeReview';

/** Badge for one field's confidence: level and how many records back the kept value. */
export function ConfidenceBadge({ c }: { c: FieldConfidence }) {
  return (
    <span className={`badge badge-plain conf-${c.level}`} title={c.reason}>
      {c.level === 'reviewed' ? 'reviewed' : `${c.level} confidence`}
      {c.filled > 1 && ` · ${c.agreeing} of ${c.filled}`}
    </span>
  );
}

interface Props {
  records: ContactRecord[];
  groups: DuplicateGroup[];
  onMerge: (recordIds: string[], choices: FieldChoice[]) => void;
  onDismiss: (group: DuplicateGroup) => void;
  onMergeBatch: (merges: { recordIds: string[]; choices: FieldChoice[] }[]) => void;
}

export function DuplicatesPanel({ records, groups, onMerge, onDismiss, onMergeBatch }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [level, setLevel] = useState<'all' | 'likely' | 'possible'>('all');
  const [reviewing, setReviewing] = useState(false);
  const byId = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);
  const plan = useMemo(() => planBatchMerge(groups, records), [groups, records]);

  const visible = groups.filter((g) => level === 'all' || g.level === level);
  const selected = groups.find((g) => g.id === selectedId) ?? visible[0];

  if (groups.length === 0) {
    return (
      <section className="panel">
        <h3>No duplicates found</h3>
        <p className="muted">Every record looks like a different person.</p>
      </section>
    );
  }

  if (reviewing && plan.candidates.length > 0) {
    return (
      <BatchMergeReview
        plan={plan}
        byId={byId}
        onCancel={() => setReviewing(false)}
        onConfirm={(groupIds) => {
          const chosen = plan.candidates.filter((c) => groupIds.includes(c.groupId));
          onMergeBatch(chosen.map((c) => ({ recordIds: c.recordIds, choices: c.choices })));
          setReviewing(false);
          setSelectedId(null);
        }}
      />
    );
  }

  return (
    <div className="dupes">
      <section className="panel dupes-list">
        <div className="toolbar">
          <h3>{visible.length} groups</h3>
          {plan.candidates.length > 0 && (
            <button type="button" className="btn btn-small" onClick={() => setReviewing(true)}>
              Merge all likely ({plan.candidates.length})…
            </button>
          )}
          <label>
            Show{' '}
            <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
              <option value="all">All</option>
              <option value="likely">Likely (90%+)</option>
              <option value="possible">Possible (75–89%)</option>
            </select>
          </label>
        </div>
        <ul>
          {visible.map((g) => {
            const first = byId.get(g.recordIds[0]);
            return (
              <li key={g.id}>
                <button type="button" className={`group ${selected?.id === g.id ? 'selected' : ''}`} onClick={() => setSelectedId(g.id)}>
                  <span>
                    <strong>{first ? `${first.firstName} ${first.lastName}` : g.id}</strong>
                    <small>{g.recordIds.join(', ')}</small>
                  </span>
                  <span className={`badge badge-${g.level}`}>{Math.round(g.bestScore * 100)}%</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {selected && (
        <MergeEditor
          key={`${selected.id}:${selected.recordIds.join()}`}
          group={selected}
          records={selected.recordIds.map((id) => byId.get(id)!).filter(Boolean)}
          onMerge={(choices) => { onMerge(selected.recordIds, choices); setSelectedId(null); }}
          onDismiss={() => { onDismiss(selected); setSelectedId(null); }}
        />
      )}
    </div>
  );
}

interface EditorProps {
  group: DuplicateGroup;
  records: ContactRecord[];
  onMerge: (choices: FieldChoice[]) => void;
  onDismiss: () => void;
}

function MergeEditor({ group, records, onMerge, onDismiss }: EditorProps) {
  const proposal = useMemo(() => proposeMerge(records), [records]);
  const [choices, setChoices] = useState<FieldChoice[]>(proposal);
  const keepId = survivorId(records.map((r) => r.id));
  const reasons = [...new Set(group.pairs.flatMap((p) => p.reasons))];
  const confidence = useMemo(() => mergeConfidence(choices, records), [choices, records]);

  const choose = (field: (typeof CONTACT_FIELDS)[number], record: ContactRecord) =>
    setChoices((current) =>
      current.map((c) => (c.field === field ? { field, value: record[field], fromRecordId: record.id, rule: 'reviewer choice' } : c))
    );

  return (
    <section className="panel merge" aria-label="Merge editor">
      <div className="merge-head">
        <div>
          <h3>
            {records.length} records, {Math.round(group.bestScore * 100)}% match
          </h3>
          <p className="muted">{reasons.join(' · ')}</p>
        </div>
        <span className={`badge badge-${group.level}`}>{group.level}</span>
      </div>

      <p className={`alert conf-summary conf-summary-${confidence.overall}`} role="status">
        <strong>Merge confidence: {confidence.overall}.</strong>{' '}
        {confidence.toCheck.length === 0
          ? 'The records agree on every value the rules decided, or a reviewer chose it.'
          : `Check ${confidence.toCheck.length === 1 ? 'this field' : `these ${confidence.toCheck.length} fields`} before merging: ${confidence.toCheck
              .map((f) => FIELD_LABELS[f.field])
              .join(', ')}.`}
      </p>

      <div className="table-wrap">
        <table className="table merge-table">
          <thead>
            <tr>
              <th scope="col">Field</th>
              {records.map((r) => (
                <th scope="col" key={r.id} className="mono">
                  {r.id}
                  {r.id === keepId && <small> (keeps ID)</small>}
                </th>
              ))}
              <th scope="col">Rule and confidence</th>
            </tr>
          </thead>
          <tbody>
            {CONTACT_FIELDS.map((field) => {
              const choice = choices.find((c) => c.field === field)!;
              const distinct = new Set(records.map((r) => r[field])).size > 1;
              const conf = confidence.fields.find((f) => f.field === field)!;
              return (
                <tr key={field} className={distinct ? `differs differs-${conf.level}` : ''}>
                  <th scope="row">{FIELD_LABELS[field]}</th>
                  {records.map((r) => (
                    <td key={r.id}>
                      <label className="pick">
                        <input
                          type="radio"
                          name={`${group.id}-${field}`}
                          checked={choice.fromRecordId === r.id && choice.value === r[field]}
                          onChange={() => choose(field, r)}
                          aria-label={`Use ${FIELD_LABELS[field]} from ${r.id}`}
                        />
                        <span className="mono">{r[field] || <em className="muted">empty</em>}</span>
                      </label>
                    </td>
                  ))}
                  <td className="small muted">
                    {distinct && (
                      <>
                        {choice.rule}
                        {choice.standardFormat && <span className="block">kept the standard format</span>}
                        <span className="block">
                          <ConfidenceBadge c={conf} />
                        </span>
                        {conf.hint && <span className="block conf-hint">{conf.hint}</span>}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="merge-actions">
        <button type="button" className="btn" onClick={onDismiss}>
          Not the same person
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onMerge(choices)}>
          Merge into {keepId}
        </button>
      </div>
    </section>
  );
}
