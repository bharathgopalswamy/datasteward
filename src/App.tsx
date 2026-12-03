import { useEffect, useMemo, useReducer, useState } from 'react';
import {
  buildQualityReport,
  findDuplicatePairs,
  groupPairs,
  initialState,
  lastUndoable,
  reducer,
  serializeProfile,
  validateAll,
  type ContactField,
  type ContactRecord,
  type DuplicateGroup,
  type FieldChoice,
} from './core';
import { AuditPanel } from './components/AuditPanel';
import { DuplicatesPanel } from './components/DuplicatesPanel';
import { ExportPanel } from './components/ExportPanel';
import { ImportPanel } from './components/ImportPanel';
import { IssuesPanel } from './components/IssuesPanel';
import { OverviewPanel } from './components/OverviewPanel';
import { RulesPanel } from './components/RulesPanel';

type Tab = 'overview' | 'issues' | 'duplicates' | 'rules' | 'audit' | 'export';

interface Props {
  /** Injected so tests (and screenshots) get the same results every day. */
  now?: () => Date;
}

export default function App({ now = () => new Date() }: Props) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [tab, setTab] = useState<Tab>('overview');
  const [rule, setRule] = useState('all');
  const [notes, setNotes] = useState<string[]>([]);
  const [referenceDate] = useState(now);

  const { profile } = state;
  const issues = useMemo(() => validateAll(state.records, referenceDate, profile), [state.records, referenceDate, profile]);
  const report = useMemo(() => buildQualityReport(state.records, issues), [state.records, issues]);
  // The import-time score is recalculated with the current profile, so "since import" compares like with like.
  const initialScore = useMemo(
    () => buildQualityReport(state.original, validateAll(state.original, referenceDate, profile)).averageScore,
    [state.original, referenceDate, profile]
  );
  const dismissed = useMemo(() => new Set(state.dismissedPairs), [state.dismissedPairs]);
  const groups = useMemo(
    () => groupPairs(findDuplicatePairs(state.records, dismissed, profile)),
    [state.records, dismissed, profile]
  );

  const at = () => now().toISOString();
  const hasData = state.records.length > 0 || state.audit.length > 0;
  const undoable = lastUndoable(state);

  // Ctrl+Z / Cmd+Z undoes the last change, except while typing in a field
  // (there the browser's own text undo is what the person expects).
  useEffect(() => {
    if (!undoable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      dispatch({ type: 'undo', at: now().toISOString() });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoable, now]);

  const handleImport = (fileName: string, records: ContactRecord[], importNotes: string[]) => {
    dispatch({ type: 'import', fileName, records, at: at() });
    setNotes(importNotes);
    setTab('overview');
    setRule('all');
  };

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'issues', label: 'Issues', count: issues.length },
    { id: 'duplicates', label: 'Duplicates', count: groups.length },
    { id: 'rules', label: 'Rules' },
    { id: 'audit', label: 'Audit log', count: state.audit.length },
    { id: 'export', label: 'Export' },
  ];

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="logo" aria-hidden="true">DS</span>
          <div>
            <strong>DataSteward</strong>
            <small>CRM data-quality workbench</small>
          </div>
        </div>
        {hasData && (
          <div className="file">
            <span className="mono">{state.fileName}</span>
            <button
              type="button"
              className="btn btn-small"
              disabled={!undoable}
              title={undoable ? `Undo: ${undoable.summary} (Ctrl+Z)` : 'Nothing to undo'}
              aria-label={undoable ? `Undo: ${undoable.summary}` : 'Undo (nothing to undo)'}
              onClick={() => dispatch({ type: 'undo', at: at() })}
            >
              Undo
            </button>
            <button type="button" className="btn btn-small" onClick={() => { dispatch({ type: 'reset' }); setNotes([]); }}>
              Start over
            </button>
          </div>
        )}
      </header>

      <main className="main">
        {!hasData ? (
          <ImportPanel onImport={handleImport} />
        ) : (
          <>
            {notes.map((n) => (
              <p key={n} className="alert">{n}</p>
            ))}
            <nav className="tabs" aria-label="Sections">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`tab ${tab === t.id ? 'active' : ''}`}
                  aria-current={tab === t.id ? 'page' : undefined}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                  {t.count !== undefined && <span className="count">{t.count}</span>}
                </button>
              ))}
            </nav>

            {tab === 'overview' && (
              <OverviewPanel
                report={report}
                initialScore={initialScore}
                duplicateGroups={groups.length}
                likelyGroups={groups.filter((g) => g.level === 'likely').length}
                profileName={profile.name}
                onApplyFixes={() => dispatch({ type: 'applyFixes', issues, at: at() })}
                onOpen={(next, nextRule) => { setTab(next); if (nextRule) setRule(nextRule); }}
              />
            )}
            {tab === 'issues' && (
              <IssuesPanel
                records={state.records}
                issues={issues}
                rule={rule}
                onRuleChange={setRule}
                onEdit={(recordId: string, field: ContactField, value: string) => dispatch({ type: 'editField', recordId, field, value, at: at() })}
              />
            )}
            {tab === 'duplicates' && (
              <DuplicatesPanel
                records={state.records}
                groups={groups}
                onMerge={(recordIds: string[], choices: FieldChoice[]) => dispatch({ type: 'merge', recordIds, choices, at: at() })}
                onDismiss={(group: DuplicateGroup) => dispatch({ type: 'dismissPairs', pairs: group.pairs.map((p) => ({ a: p.a, b: p.b })), at: at() })}
                onMergeBatch={(merges) => dispatch({ type: 'mergeBatch', merges, at: at() })}
              />
            )}
            {tab === 'rules' && (
              <RulesPanel
                // Remount when the applied profile changes (apply, undo), so the editor shows what is in effect.
                key={serializeProfile(profile)}
                profile={profile}
                records={state.records}
                dismissed={dismissed}
                referenceDate={referenceDate}
                onApply={(next) => dispatch({ type: 'setProfile', profile: next, at: at() })}
              />
            )}
            {tab === 'audit' && <AuditPanel audit={state.audit} />}
            {tab === 'export' && (
              <ExportPanel
                fileName={state.fileName}
                records={state.records}
                originalCount={state.original.length}
                audit={state.audit}
                report={report}
                initialScore={initialScore}
              />
            )}
          </>
        )}
      </main>

      <footer className="footer">
        DataSteward · a portfolio project by Bharath Gopalsamy · all demo data is fictional · files never leave your browser
      </footer>
    </div>
  );
}
