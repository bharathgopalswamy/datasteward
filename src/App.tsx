import { useEffect, useReducer, useState } from 'react';
import {
  initialState,
  lastUndoable,
  nextRedoable,
  reducer,
  serializeProfile,
  type ContactField,
  type ContactRecord,
  type DuplicateGroup,
  type FieldChoice,
  type Issue,
} from './core';
import { AnalysisStatus } from './components/AnalysisStatus';
import { AuditPanel } from './components/AuditPanel';
import { DuplicatesPanel } from './components/DuplicatesPanel';
import { ExportPanel } from './components/ExportPanel';
import { ImportPanel } from './components/ImportPanel';
import { IssuesPanel } from './components/IssuesPanel';
import { OverviewPanel } from './components/OverviewPanel';
import { RulesPanel } from './components/RulesPanel';
import { useAnalysis, type AnalysisOptions } from './useAnalysis';
import type { CsvImportOptions } from './useCsvImport';

type Tab = 'overview' | 'issues' | 'duplicates' | 'rules' | 'audit' | 'export';

interface Props {
  /** Injected so tests (and screenshots) get the same results every day. */
  now?: () => Date;
  /** When to use a Web Worker and how to create it (tests pass a fake worker). */
  analysisOptions?: AnalysisOptions;
  /** When to read files in a Web Worker and how to create it (tests pass a fake worker). */
  importOptions?: CsvImportOptions;
}

const NO_ISSUES: Issue[] = [];
const NO_GROUPS: DuplicateGroup[] = [];
/** Tabs that show analysis results; they wait for a background run to finish. */
const RESULT_TABS: readonly Tab[] = ['overview', 'issues', 'duplicates', 'export'];

export default function App({ now = () => new Date(), analysisOptions, importOptions }: Props) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [tab, setTab] = useState<Tab>('overview');
  const [rule, setRule] = useState('all');
  const [notes, setNotes] = useState<string[]>([]);
  const [referenceDate] = useState(now);

  const { profile } = state;
  // Validation, quality report and duplicate groups. Files of 10,000+ rows are
  // analysed in a Web Worker so the page keeps responding (see useAnalysis.ts).
  const analysis = useAnalysis(
    { records: state.records, original: state.original, dismissedPairs: state.dismissedPairs, profile, referenceDate },
    analysisOptions
  );
  const busy = !analysis.result;
  const issues = analysis.result?.issues ?? NO_ISSUES;
  const groups = analysis.result?.groups ?? NO_GROUPS;
  const report = analysis.result?.report;
  const initialScore = analysis.result?.initialScore ?? 0;

  const at = () => now().toISOString();
  const hasData = state.records.length > 0 || state.audit.length > 0;
  const undoable = lastUndoable(state);
  const redoable = nextRedoable(state);

  // Ctrl+Z / Cmd+Z undoes the last change; Ctrl+Shift+Z / Cmd+Shift+Z or Ctrl+Y
  // redoes it. Not while typing in a field: there the browser's own text undo
  // is what the person expects.
  useEffect(() => {
    if (!undoable && !redoable) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const type = key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && !e.shiftKey ? 'redo' : undefined;
      if (!type || (type === 'undo' ? !undoable : !redoable)) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      dispatch({ type, at: now().toISOString() });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoable, redoable, now]);

  const handleImport = (fileName: string, records: ContactRecord[], importNotes: string[]) => {
    dispatch({ type: 'import', fileName, records, at: at() });
    setNotes(importNotes);
    setTab('overview');
    setRule('all');
  };

  const tabs: { id: Tab; label: string; count?: number | string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'issues', label: 'Issues', count: busy ? '…' : issues.length },
    { id: 'duplicates', label: 'Duplicates', count: busy ? '…' : groups.length },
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
            <button
              type="button"
              className="btn btn-small"
              disabled={!redoable}
              title={redoable ? `Redo: ${redoable.summary} (Ctrl+Shift+Z or Ctrl+Y)` : 'Nothing to redo'}
              aria-label={redoable ? `Redo: ${redoable.summary}` : 'Redo (nothing to redo)'}
              onClick={() => dispatch({ type: 'redo', at: at() })}
            >
              Redo
            </button>
            <button type="button" className="btn btn-small" onClick={() => { dispatch({ type: 'reset' }); setNotes([]); }}>
              Start over
            </button>
          </div>
        )}
      </header>

      <main className="main">
        {!hasData ? (
          <ImportPanel onImport={handleImport} importOptions={importOptions} />
        ) : (
          <>
            {notes.map((n) => (
              <p key={n} className="alert">{n}</p>
            ))}
            {analysis.workerError && (
              <p className="alert">
                Background processing is not available ({analysis.workerError}), so the file was analysed on the page
                itself. Results are the same; the page may pause while large files are checked.
              </p>
            )}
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

            {busy && RESULT_TABS.includes(tab) && (
              <AnalysisStatus progress={analysis.progress ?? { stage: 'validate', label: 'Starting', percent: 0 }} records={state.records.length} />
            )}
            {tab === 'overview' && report && (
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
            {tab === 'issues' && !busy && (
              <IssuesPanel
                records={state.records}
                issues={issues}
                rule={rule}
                onRuleChange={setRule}
                onEdit={(recordId: string, field: ContactField, value: string) => dispatch({ type: 'editField', recordId, field, value, at: at() })}
              />
            )}
            {tab === 'duplicates' && !busy && (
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
                // Remount when the applied profile changes (apply, undo, redo), so the editor shows what is in effect.
                key={serializeProfile(profile)}
                profile={profile}
                records={state.records}
                dismissedPairs={state.dismissedPairs}
                referenceDate={referenceDate}
                current={analysis.result}
                analysisOptions={analysisOptions}
                onApply={(next) => dispatch({ type: 'setProfile', profile: next, at: at() })}
              />
            )}
            {tab === 'audit' && <AuditPanel audit={state.audit} />}
            {tab === 'export' && report && (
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
