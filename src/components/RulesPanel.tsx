import { useMemo, useState, type ChangeEvent } from 'react';
import {
  BUILT_IN_NICKNAMES,
  CONTACT_FIELDS,
  DEFAULT_PROFILE,
  FIELD_LABELS,
  PROFILE_LIMITS,
  RULES,
  RULE_IDS,
  diffProfiles,
  findDuplicatePairs,
  groupPairs,
  nicknameLines,
  parseNicknameLines,
  parseProfile,
  profileErrors,
  serializeProfile,
  validateAll,
  type ContactField,
  type ContactRecord,
  type RuleId,
  type RuleProfile,
  type Severity,
} from '../core';
import { downloadText } from '../download';

interface Props {
  /** The profile in effect. The panel edits a copy and only changes this through `onApply`. */
  profile: RuleProfile;
  records: ContactRecord[];
  dismissed: ReadonlySet<string>;
  referenceDate: Date;
  onApply: (profile: RuleProfile) => void;
}

interface Preview {
  issues: number;
  errors: number;
  groups: number;
  likely: number;
  byRule: Map<string, number>;
}

function preview(records: ContactRecord[], dismissed: ReadonlySet<string>, referenceDate: Date, profile: RuleProfile): Preview {
  const issues = validateAll(records, referenceDate, profile);
  const groups = groupPairs(findDuplicatePairs(records, dismissed, profile));
  const byRule = new Map<string, number>();
  for (const i of issues) byRule.set(i.rule, (byRule.get(i.rule) ?? 0) + 1);
  return {
    issues: issues.length,
    errors: issues.filter((i) => i.severity === 'error').length,
    groups: groups.length,
    likely: groups.filter((g) => g.level === 'likely').length,
    byRule,
  };
}

const fileSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile';

export function RulesPanel({ profile, records, dismissed, referenceDate, onApply }: Props) {
  const [draft, setDraft] = useState<RuleProfile>(() => structuredClone(profile));
  const [nickText, setNickText] = useState(() => nicknameLines(profile.nicknames));
  const [fileMessage, setFileMessage] = useState<{ tone: 'info' | 'error'; lines: string[] } | null>(null);

  const nickParse = useMemo(() => parseNicknameLines(nickText), [nickText]);
  const candidate: RuleProfile = useMemo(() => ({ ...draft, nicknames: nickParse.nicknames }), [draft, nickParse]);
  const errors = useMemo(() => [...nickParse.errors, ...profileErrors(candidate)], [nickParse, candidate]);
  const changes = useMemo(() => diffProfiles(profile, candidate), [profile, candidate]);

  const current = useMemo(() => preview(records, dismissed, referenceDate, profile), [records, dismissed, referenceDate, profile]);
  const next = useMemo(
    () => (errors.length ? null : preview(records, dismissed, referenceDate, candidate)),
    [errors, records, dismissed, referenceDate, candidate]
  );

  const setRule = (id: RuleId, patch: Partial<{ enabled: boolean; severity: Severity }>) =>
    setDraft((d) => ({ ...d, rules: { ...d.rules, [id]: { ...d.rules[id], ...patch } } }));

  const toggleRequired = (field: ContactField, on: boolean) =>
    setDraft((d) => ({
      ...d,
      requiredFields: CONTACT_FIELDS.filter((f) => (f === field ? on : d.requiredFields.includes(f))),
    }));

  const setNumber = (key: 'minAge' | 'maxAge' | 'likelyThreshold' | 'possibleThreshold') => (e: ChangeEvent<HTMLInputElement>) =>
    setDraft((d) => ({ ...d, [key]: e.target.valueAsNumber }));

  const load = (p: RuleProfile) => {
    setDraft(structuredClone(p));
    setNickText(nicknameLines(p.nicknames));
  };

  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 256 * 1024) {
      setFileMessage({ tone: 'error', lines: [`${file.name} is too large to be a rule profile.`] });
      return;
    }
    const result = parseProfile(await file.text());
    if (!result.profile) {
      setFileMessage({ tone: 'error', lines: [`${file.name} was not loaded:`, ...result.errors] });
      return;
    }
    load(result.profile);
    setFileMessage({ tone: 'info', lines: [`Loaded "${result.profile.name}" from ${file.name}. Review the preview, then apply.`] });
  };

  const numberValue = (n: number) => (Number.isNaN(n) ? '' : n);

  return (
    <div className="stack">
      <section className="panel">
        <div className="toolbar">
          <h3>Rule profile</h3>
          <label className="file-button btn btn-small">
            Import profile (JSON)
            <input type="file" accept=".json,application/json" onChange={importFile} />
          </label>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => downloadText(serializeProfile(profile), `${fileSlug(profile.name)}.datasteward-profile.json`, 'application/json')}
          >
            Export profile
          </button>
          <button type="button" className="btn btn-small" onClick={() => load(DEFAULT_PROFILE)}>
            Load defaults
          </button>
        </div>
        <p className="muted">
          Decide which checks run, how serious each one is and how sure a duplicate match must be. Changes are previewed
          below and only take effect when you apply them; applying is logged in the audit trail and can be undone. Export
          the profile to share the same settings with your team.
        </p>
        <label className="field">
          <span>Profile name</span>
          <input value={draft.name} maxLength={80} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
        </label>
        {fileMessage && (
          <div className={`alert ${fileMessage.tone === 'error' ? 'alert-error' : ''}`} role={fileMessage.tone === 'error' ? 'alert' : 'status'}>
            {fileMessage.lines.map((l) => (
              <div key={l}>{l}</div>
            ))}
          </div>
        )}
      </section>

      <section className="panel callout" aria-label="Preview">
        <div>
          <h3>{changes.length ? `${changes.length} unsaved change${changes.length === 1 ? '' : 's'}` : 'No unsaved changes'}</h3>
          {errors.length > 0 ? (
            <ul className="errors" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Issues: {current.issues} → <strong>{next!.issues}</strong> ({current.errors} → {next!.errors} errors) · Duplicate groups:{' '}
              {current.groups} → <strong>{next!.groups}</strong> ({current.likely} → {next!.likely} likely)
            </p>
          )}
        </div>
        <div className="actions">
          <button type="button" className="btn" disabled={!changes.length} onClick={() => load(profile)}>
            Discard
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!changes.length || errors.length > 0}
            onClick={() => onApply(candidate)}
          >
            Apply changes
          </button>
        </div>
      </section>

      <section className="panel">
        <h3>Validation rules</h3>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Rule</th>
                <th scope="col">On</th>
                <th scope="col">Severity</th>
                <th scope="col" className="num">Issues now</th>
                <th scope="col" className="num">With changes</th>
              </tr>
            </thead>
            <tbody>
              {RULE_IDS.map((id) => {
                const setting = draft.rules[id];
                return (
                  <tr key={id} className={setting.enabled ? undefined : 'off'}>
                    <td>
                      {RULES[id]}
                      <div className="mono muted small">{id}</div>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={setting.enabled}
                        aria-label={`Run rule: ${RULES[id]}`}
                        onChange={(e) => setRule(id, { enabled: e.target.checked })}
                      />
                    </td>
                    <td>
                      <select
                        value={setting.severity}
                        disabled={!setting.enabled}
                        aria-label={`Severity: ${RULES[id]}`}
                        onChange={(e) => setRule(id, { severity: e.target.value as Severity })}
                      >
                        <option value="error">error</option>
                        <option value="warning">warning</option>
                      </select>
                    </td>
                    <td className="num">{current.byRule.get(id) ?? 0}</td>
                    <td className="num">{next ? (next.byRule.get(id) ?? 0) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid-2">
        <section className="panel">
          <h3>Required fields</h3>
          <p className="muted small">An empty required field raises the "Required field is empty" rule.</p>
          <div className="checks">
            {CONTACT_FIELDS.map((f) => (
              <label key={f}>
                <input type="checkbox" checked={draft.requiredFields.includes(f)} onChange={(e) => toggleRequired(f, e.target.checked)} />
                {FIELD_LABELS[f]}
              </label>
            ))}
          </div>

          <h3 className="spaced">Date of birth</h3>
          <div className="inline-fields">
            <label className="field">
              <span>Minimum age</span>
              <input type="number" min={PROFILE_LIMITS.minAge} max={PROFILE_LIMITS.maxAge} step={1} value={numberValue(draft.minAge)} onChange={setNumber('minAge')} />
            </label>
            <label className="field">
              <span>Maximum age</span>
              <input type="number" min={PROFILE_LIMITS.minAge} max={PROFILE_LIMITS.maxAge} step={1} value={numberValue(draft.maxAge)} onChange={setNumber('maxAge')} />
            </label>
          </div>
          <p className="muted small">Ages outside this range raise "Date of birth is in the future or implausible".</p>
        </section>

        <section className="panel">
          <h3>Duplicate matching</h3>
          <div className="inline-fields">
            <label className="field">
              <span>"Likely" at or above</span>
              <input
                type="number"
                min={PROFILE_LIMITS.minPossibleThreshold}
                max={PROFILE_LIMITS.maxThreshold}
                step={0.01}
                value={numberValue(draft.likelyThreshold)}
                onChange={setNumber('likelyThreshold')}
              />
            </label>
            <label className="field">
              <span>"Possible" at or above</span>
              <input
                type="number"
                min={PROFILE_LIMITS.minPossibleThreshold}
                max={PROFILE_LIMITS.maxThreshold}
                step={0.01}
                value={numberValue(draft.possibleThreshold)}
                onChange={setNumber('possibleThreshold')}
              />
            </label>
          </div>
          <p className="muted small">
            Match scores run from 0 to 1. Lower thresholds find more duplicates but also more false matches for a person to dismiss.
          </p>

          <label className="field spaced">
            <span>Extra nicknames (one per line: nickname = formal name)</span>
            <textarea rows={5} value={nickText} placeholder={'raj = rajesh\nsasha = alexander'} onChange={(e) => setNickText(e.target.value)} />
          </label>
          <details>
            <summary>Built-in nicknames ({Object.keys(BUILT_IN_NICKNAMES).length})</summary>
            <p className="mono small">{nicknameLines(BUILT_IN_NICKNAMES).split('\n').join(' · ')}</p>
          </details>
        </section>
      </div>
    </div>
  );
}
