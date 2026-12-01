# Development log

What changed, why, and what to understand about it. Each entry ends with interview practice questions.

---

## 2026-12-01 (evening) — v0.2: undo with an append-only audit trail

### What changed

| Area | What | Files |
|---|---|---|
| Reducer | `reducer` now wraps the old logic (`apply`) and records an `UndoStep` (records + dismissed pairs before the change, and the audit entry ID) for every fix, edit, merge or dismissal that changed something; new `undo` action; max 50 steps; import/reset clear it | `core/store.ts` |
| Dismissals | "Not the same person" on a group was one action per pair (3 audit entries for a 3-record group); now one `dismissPairs` action → one audit entry, one undo step | `core/store.ts`, `App.tsx` |
| Audit model | New `undo` action type and optional `undoes` link on `AuditEntry` | `core/types.ts` |
| UI | Undo button in the header (label says exactly what will be undone; disabled when nothing to undo); Ctrl+Z / ⌘Z outside text fields | `App.tsx`, `index.css` |
| Audit panel | Entry numbers, "Undo" badge, undone entries struck through with "Undone by #N" | `components/AuditPanel.tsx` |
| Tests | +13 tests (89 total): undo of fixes, merges, dismissals, multiple steps, limit, no-op actions, import/reset, audit CSV rows, UI button and keyboard | `core/__tests__/store.test.ts`, `__tests__/App.test.tsx` |
| Docs | README (feature, screenshot 08, tests), ARCHITECTURE (undo design and decisions) | `README.md`, `docs/` |

### Key concepts

**Snapshot undo vs. inverse operations.** One way to undo is to write the opposite of each action ("un-merge"). That is error-prone: un-merging needs the deleted records back exactly as they were. Because the reducer never mutates records, the previous `records` array is still intact, so undo just keeps a reference to it. Memory cost is one array of pointers per step, not a copy of the data.

**Wrapping a reducer.** `reducer(state, action)` calls `apply(state, action)`; if the result is a different object and the action is undoable, it pushes a step. The business logic didn't change, so all the earlier tests still describe it, and "no change → no undo step" falls out of the existing "return the same object when nothing changes" rule.

**Append-only audit log.** Undo does not delete the merge entry. It adds entry #N+1 saying "Undid #N", with each field change reversed (from ↔ to), and the UI derives "Undone by" from that link. In compliance-minded systems (CRMs, student records, finance) this is the expected pattern: you can always see what happened, including mistakes and their corrections.

**Bounded history.** 50 steps keeps memory predictable on large files; the oldest steps are dropped first (`slice(-50)`).

**Keyboard shortcuts and focus.** Ctrl+Z inside an input should undo typing, not a merge. The handler ignores events whose target is inside an input, textarea, select or contenteditable element.

### Verified
- `npm run lint`, `npm run typecheck`: clean
- `npm test`: 89/89; `src/core` ≈ 98 % statements, `store.ts` 100 % lines
- `npm run build`: succeeds
- Production build in Chromium with the demo data: applied fixes, merged a group, undid the merge (record restored, group back in Duplicates, audit shows "Undone by #4"); 390 px width still has no horizontal scroll. Screenshot 08 from that run.

### Practice questions
1. Why store snapshots instead of writing an inverse for each action? What would make snapshots too expensive?
2. Why does undo add an audit entry instead of removing the original one?
3. A reviewer merges, then edits the merged record, then undoes twice. Walk through the state and the audit log.
4. Why is "Not the same person" on a group now a single action?
5. How would you add redo, and what should happen to the redo stack when a new change is made?
6. Why is Ctrl+Z ignored while a text field has focus?

---

## 2026-12-01 — v0.1: first complete version

### What was built

| Area | What | Files |
|---|---|---|
| Import | RFC 4180 CSV parser, header auto-mapping, 5 MB limit, clear errors | `core/csv.ts`, `core/mapping.ts`, `components/ImportPanel.tsx` |
| Validation | 16 rules with severity and safe suggested fixes; record score | `core/normalize.ts`, `core/rules.ts`, `core/quality.ts` |
| Dashboard | Stats, issues by rule, completeness, one-click safe fixes | `components/OverviewPanel.tsx` |
| Issues | Filter by rule/severity, pagination, inline edit | `components/IssuesPanel.tsx` |
| Duplicates | Blocking, Jaro–Winkler, nicknames, swapped names, union–find groups, merge editor with survivorship rules | `core/similarity.ts`, `core/duplicates.ts`, `core/merge.ts`, `components/DuplicatesPanel.tsx` |
| Audit | Reducer that logs every change with before/after values | `core/store.ts`, `components/AuditPanel.tsx` |
| Export | Clean records + audit CSV, formula-injection protection | `core/exporters.ts`, `components/ExportPanel.tsx` |
| Demo | Seeded fictional dataset (454 records, ~45 duplicate groups) | `core/demoData.ts` |
| Quality | 76 tests, CI (lint, type-check, coverage, build), docs, screenshots | `.github/workflows/ci.yml`, `docs/` |

### Key concepts

**Data quality vs. data cleaning.** Validation *finds* problems; cleaning *changes* data. The app separates the two: rules report issues, and only formatting fixes that cannot change meaning are applied automatically.

**Why "03/04/2001" is not auto-fixed.** In Canada both day-first and month-first dates are common. If both readings are real dates the parser returns "ambiguous" and a person decides. "25/12/2001" has only one valid reading, so it is converted.

**Jaro–Winkler.** Measures how many characters two strings share in roughly the same position, minus transpositions, with a bonus for a shared prefix. Good for short names and typing errors ("Mensah"/"Mesnah" ≈ 0.97).

**Blocking.** Comparing every record with every other is n²/2 (≈103,000 pairs for 454 records). Blocking only compares records sharing a key (same email, same phone, same Soundex surname + birth date, …): ≈460 comparisons here.

**Soundex.** Encodes a name by sound: first letter + three digits ("Robert" and "Rupert" → R163). Used only to build blocks, not to decide matches.

**Union–find.** If A≈B and B≈C, all three are one person. Union–find joins pairs into groups in almost linear time.

**Survivorship.** When merging, which value wins? Empty values lose, invalid values lose to valid ones, agreed values win, otherwise the newest record wins — and the reviewer can override. These are the same ideas MDM (master data management) tools use.

**Reducer + audit.** Every state change goes through one pure function, which also writes the audit entry. That makes the history trustworthy and the logic testable without a browser.

**CSV injection.** A cell beginning with `=`, `+`, `-` or `@` can run as a formula in Excel. Exported cells like that are prefixed with `'`.

### Verified
- `npm run lint`, `npm run typecheck`: clean
- `npm test`: 76/76; `src/core` ≈ 98 % statements, 94 % branches
- `npm run build`: succeeds (~82 kB gzipped JS)
- Manual run of the production build in Chromium (desktop and 390 px phone width, no horizontal scroll); screenshots 01–07 from that run

### Practice questions
1. Walk through what happens from dropping a CSV to seeing the duplicate groups.
2. Why does a different email count only half against a match, and why does a different date of birth cap the score?
3. What is blocking, what does it trade away, and why are blocks over 50 records skipped?
4. How would you decide the 0.90 / 0.75 thresholds with real data? (Label a sample, measure precision and recall.)
5. Why keep the oldest record ID after a merge?
6. The file has 200,000 rows. What changes?
