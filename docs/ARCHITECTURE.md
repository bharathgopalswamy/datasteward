# Architecture

DataSteward is a single-page React application with no backend. All business logic lives in `src/core` as plain TypeScript functions with no React imports, so it is unit-tested directly and runs unchanged in a Web Worker for large files (and could move to a Node service the same way). React components only display state and dispatch actions.

## Overview

```mermaid
flowchart LR
  F[CSV file] --> P[csv.ts<br/>parseCsv] --> M[mapping.ts<br/>headers → fields]
  M --> S[(WorkbenchState<br/>records · original · dismissedPairs · audit · undoStack · redoStack · profile)]

  S --> V[rules.ts<br/>validateAll] --> Q[quality.ts<br/>report + scores]
  S --> D[duplicates.ts<br/>block → score → group]

  subgraph UI [React components]
    O[Overview] --- I[Issues] --- DU[Duplicates + merge editor] --- RU[Rules] --- A[Audit log] --- E[Export]
  end

  Q --> O
  V --> I
  D --> DU
  DU -->|proposeMerge| MG[merge.ts<br/>survivorship]
  O & I & DU -->|dispatch action| R[store.ts<br/>reducer]
  H[Header: Undo / Ctrl+Z · Redo / Ctrl+Shift+Z] -->|undo / redo| R
  J[profile JSON] -->|parseProfile| RU
  RU -->|setProfile| R
  S -. profile .-> V & D
  R --> S
  S --> X[exporters.ts<br/>clean CSV · audit CSV] --> E
```

## Data flow

1. **Import** — `useCsvImport` reads the file (in the import worker from 1 MB, see *Large files*); `importCsvFile` streams its bytes through a UTF-8 `TextDecoder` into `CsvParser`, which turns text into rows (RFC 4180: quoted commas, doubled quotes, line breaks inside quotes, CRLF/LF, Excel BOM; an unclosed quote is rejected rather than guessed). `rowsToRecords` maps headers to the 12 known fields using a synonym list and gives each row a stable ID (`R0001`…).
2. **State** — `useReducer(reducer)` holds the current records, the untouched imported records (for the "since import" score), dismissed duplicate pairs, the audit log, the undo and redo stacks and the active rule profile.
3. **Derived data** — on every change `App` recomputes, through `useAnalysis`: issues (`validateAll(records, date, profile)`), the quality report, and duplicate groups (`findDuplicatePairs(records, dismissed, profile)`), all in one function, `analyze` in `core/analysis.ts`. The import-time score is recomputed with the current profile too, so "since import" always compares like with like. Nothing derived is stored, so it can never be out of date. For files under 10,000 rows `analyze` runs directly (memoised); for larger ones it runs in a Web Worker (see *Large files* below).
4. **Actions** — `import`, `applyFixes`, `editField`, `merge`, `mergeBatch`, `dismissPairs`, `setProfile`, `undo`, `redo`, `reset`. Each returns a new state and appends an audit entry with field-level before/after values. Actions that would change nothing return the same state object (no empty audit entries and no undo step). "Not the same person" on a group is one `dismissPairs` action, so it is one audit entry and one undo step.
5. **Rule profile** — the Rules tab edits a *draft* copy of the profile and previews its effect (issue and duplicate counts, per-rule counts) by running the same core functions on the draft. Nothing changes until **Apply**, which dispatches one `setProfile` action. The reducer computes `diffProfiles(old, new)`; no differences → no change, otherwise it appends a `profile` audit entry whose `settings` list each changed setting (`Rule: whitespace`, `on, warning` → `off`). The profile survives a new import and "Start over" because it is configuration, not data; the import entry records which profile was in effect.
6. **Undo** — the exported `reducer` wraps the internal `apply` function. When an undoable action (`applyFixes`, `editField`, `merge`, `mergeBatch`, `dismissPairs`, `setProfile`) actually changes state, it pushes an `UndoStep` — the `records`, `dismissedPairs` and `profile` *before* the change plus the ID of the audit entry it produced. `undo` pops the newest step, restores those two values and **appends** an `undo` audit entry (`undoes: <id>`, reversed field changes, restored record IDs). The audit log is never edited; the Audit panel derives "Undone by #N" from the `undoes` links. At most 50 steps are kept; `import` and `reset` clear the stack.
   **Redo** — `undo` also pushes a `RedoStep`: the data as it was *just before the undo* (that is, just after the original change) plus the `UndoStep` it popped. `redo` pops the newest redo step, restores that snapshot, pushes the `UndoStep` back (so the change can be undone again; it still points at the original entry) and appends a `redo` entry (`redoes: <id>`, the original field and setting changes again, record IDs removed again). Restoring a snapshot is exact because only `undo` and `redo` can happen between an undo and its redo: the wrapper empties the redo stack whenever any other undoable action actually changes something (a new branch of history, as in a text editor), and `import`/`reset` clear it. An action that changes nothing returns the same state, so it does not throw away the redo list. The Audit panel's status ("Undone by #N" / "Redone by #N") comes from `undoStatus(audit)`: the latest `undo` or `redo` entry pointing at each change wins.
7. **Batch merge** — `planBatchMerge(groups, records)` picks the "likely" groups whose records are all joined by likely pairs (`isLikelyConnected`: a breadth-first walk over likely pairs only) and proposes each merge with `proposeMerge`. For each it lists *conflicts*: fields where the records disagree and the value was chosen only because it is newest (`updatedAt` and `source` are excluded — newest is correct for them by definition; another spelling of the kept value, compared with `sameValueKey`, is not a conflict). `BatchMergeReview` shows the list; the reviewer unticks groups and confirms. That dispatches **one** `mergeBatch` action. The reducer applies the merges in order on a working copy; if any group refers to a missing record or two groups share a record, it returns the old state unchanged (all or nothing). It writes one `batch-merge` audit entry (summary names the first five merges, `recordIds` holds all of them, each change's `source` is prefixed with the surviving ID: `R0226 ← R0300 (most recently updated)`) and, through the same wrapper, one undo step.
8. **Export** — `recordsToCsv` and `auditToCsv` produce CSV with formula-injection protection; the browser downloads them via a Blob URL.

## Large files (Web Workers)

There are two workers: the **import worker** reads and parses files of 1 MB or more, and the **analysis worker** validates and de-duplicates files of 10,000+ rows. A large upload uses both in turn.

### Reading the file (import worker)

```mermaid
sequenceDiagram
  participant P as ImportPanel
  participant H as useCsvImport
  participant W as import.worker.ts
  P->>H: read(file)
  alt under 1 MB (or no Worker)
    H->>H: importCsvFile(file) on the main thread
  else 1 MB or more
    H->>W: postMessage({ id, file })  (the File is shared, not copied)
    loop each piece of file.stream()
      W->>W: TextDecoder (UTF-8, fatal) → CsvParser.push()
      W-->>H: { id, progress: percent, bytesRead, rows }
    end
    W->>W: CsvParser.finish() → recordsFromRows()
    W-->>H: { id, result: records + notes }  (structured clone)
    H->>W: terminate()
  end
  H-->>P: onImport(records, notes) → reducer 'import' → analysis
  Note over P,W: Cancel → terminate(); answers with an old id, or after Cancel, are ignored.<br/>Worker fails to start → same file read on the main thread, with a notice.
```

- **Streaming parser.** `CsvParser` keeps its state between pieces (current row and cell, inside quotes or not), so a quoted cell, a doubled quote `""` or a CRLF split across two pieces is read correctly: a quote at the very end of a piece is held until the next piece says whether it is `""` or a closing quote; a CR at the end sets a flag to skip a LF at the start of the next piece. `parseCsv(text)` is the same class fed one piece, so there is a single implementation. Tests split a tricky sample at every position and compare with `parseCsv`.
- **Bytes, not text.** `importCsvFile` reads `file.stream()` (64 KB pieces in jsdom, which has no `Blob.stream`), decodes with `TextDecoder('utf-8', { fatal: true, stream })` so a multi-byte letter split between pieces is joined, and a non-UTF-8 file is rejected instead of turned into `�`. Progress is bytes read / file size (0–99 %), 100 % once the records are built; only whole-percent increases are posted.
- **Same path for small files.** Under 1 MB the main thread runs the same `importCsvFile`, so records, notes and error messages are identical on both paths.
- **Measured (Chromium, production build, generated demo files; longest gap between animation frames from choosing the file until the results appear):** 4.2 MB: 117 ms before → 17–33 ms; 10 MB: 383 ms → 50–67 ms; 19 MB: 517 ms → 133–150 ms. "Before" is the previous code with the size limit lifted for the test. The remaining pause is mostly receiving the records from the worker (structured clone) and the reducer's import. Time until the tabs appear is a little longer with the worker (worker start-up and copying, e.g. 4.2 MB: 0.23–0.26 s → 0.33–0.38 s); the page stays responsive during it.

### Analysing the records (analysis worker)

```mermaid
sequenceDiagram
  participant App as App / RulesPanel
  participant Hook as useAnalysis
  participant W as analysis.worker.ts
  App->>Hook: records, original, dismissedPairs, profile, date
  alt fewer than 10,000 rows
    Hook->>Hook: analyze(input) (useMemo)
  else 10,000+ rows
    Hook->>W: new Worker · postMessage({ id, input })
    W-->>Hook: { id, progress } (whole-percent steps)
    Hook-->>App: pending + progress → AnalysisStatus panel
    W-->>Hook: { id, result }
    Hook->>W: terminate()
    Hook-->>App: result
  end
  Note over Hook,W: input changes mid-run → terminate() the old worker, start a new one;<br/>messages with an old id are ignored
```

- **One function, two places to run it.** `analyze(input, onProgress)` and `handleAnalysisRequest(request, post)` live in `core/analysis.ts` with no browser APIs. The worker file is three lines that connect `onmessage` to `handleAnalysisRequest`. Tests run the same function through a fake worker, so what is tested is what the worker runs.
- **Plain-data contract.** The input and result are structured-clone safe: the reference date is an ISO string, dismissed pairs an array; the report's `Map` of scores is cloned natively.
- **Progress.** `findDuplicatePairs` takes an optional `onProgress(done, total)` called every 250 blocks. `analyze` maps each step to a range (validation 0–10 %, baseline score 10–15 %, duplicates 15–99 %, done 100 %) and only reports whole-percent increases, so the worker posts at most ~100 messages.
- **Cancellation.** Each input gets a new worker. When the input changes (undo, a fix, another rule draft) the effect's cleanup calls `terminate()`, which stops the work immediately; the worker never has to check a "cancelled" flag. Request ids are a second guard: an answer for an older id is ignored.
- **What waits.** While a run is pending, the Overview, Issues, Duplicates and Export tabs show the progress panel instead of results, and tab counts show "…", so no action (apply fixes, merge) can use results from before the last change. Rules and Audit log stay usable; Undo stays enabled. The rule-preview draft runs through the same hook, and **Apply changes** stays disabled until its preview is shown.
- **Fallback.** If a worker can't be created (no `Worker`, e.g. jsdom) the analysis runs on the main thread. If a worker fails (`onerror` or an error message), the hook records the error, shows a notice and falls back to the main thread with the same results.

## Components

| Layer | File | Responsibility |
|---|---|---|
| Core | `csv.ts` | Parse/write CSV; prefix `= + - @` cells with `'` |
| Core | `mapping.ts` | Header synonyms, unmapped/missing column report |
| Core | `normalize.ts` | Names, email, NANP phone, Canadian postal code, province (codes, names, aliases), postal region ↔ province, unambiguous date parsing, age |
| Core | `profile.ts` | Rule profile type and defaults, `parseProfile` (validates untrusted JSON, fills defaults), `serializeProfile`, `diffProfiles`, nickname text format |
| Core | `rules.ts` | 16 validation rules, filtered and graded by the profile; `suggestedValue` only for formatting-only fixes; record score |
| Core | `quality.ts` | Dataset report: average score, clean records, errors, issues by rule, completeness |
| Core | `similarity.ts` | Jaro–Winkler, Soundex, nickname canonicalisation (built-in list + profile nicknames) |
| Core | `duplicates.ts` | Blocking keys, pair scoring with reasons, thresholds, union–find grouping |
| Core | `merge.ts` | Survivorship proposal (`sameValueKey`, `isStandardFormat`), survivor ID |
| Core | `batchMerge.ts` | Which likely groups can be merged in bulk (`isLikelyConnected`), proposed merges, values to check and their confidence |
| Core | `confidence.ts` | `fieldConfidence` / `mergeConfidence` (high, medium, low, reviewed; support "n of m"), `disagreementHint` (swapped names, nickname, likely typo), `confidenceNote` for the audit log |
| Core | `store.ts` | Reducer and audit log |
| Core | `exporters.ts` | Clean-records and audit CSV |
| Core | `demoData.ts` | Seeded generator of fictional inquiries with realistic defects and duplicates |
| Core | `analysis.ts` | `analyze` (issues, report, baseline score, duplicate groups, progress) and the worker message protocol |
| App | `analysis.worker.ts` | Web Worker entry point |
| App | `useAnalysis.ts` | Chooses main thread or worker, tracks progress, cancels stale runs, falls back on worker errors |
| UI | `components/*` | One component per tab; `DuplicatesPanel` contains the `MergeEditor` and opens `BatchMergeReview`; `RulesPanel` holds the draft profile and preview; `AnalysisStatus` is the progress panel |

## Data model

```ts
type ContactRecord = { id: string } & Record<ContactField, string>; // 12 string fields

interface Issue { recordId; field; rule; severity: 'error' | 'warning'; message; suggestedValue?: string }

interface DuplicatePair { key: 'R0001|R0042'; a; b; score: number; level: 'likely' | 'possible'; reasons: string[] }
interface DuplicateGroup { id; recordIds: string[]; pairs: DuplicatePair[]; level; bestScore }

interface AuditEntry {
  id: number; at: string /* ISO */; action: 'import' | 'auto-fix' | 'merge' | 'batch-merge' | 'dismiss-duplicate' | 'edit' | 'profile' | 'undo' | 'redo';
  recordIds: string[]; summary: string;
  changes: { field; from; to; source }[];   // source = rule, reviewer, "R0042 (most recently updated)", "undo of #3" or "redo of #3"
  undoes?: number;                           // only on 'undo' entries
  redoes?: number;                           // only on 'redo' entries
  settings?: { setting; from; to }[];        // 'profile' entries and their undos/redos
}

interface UndoStep { entryId: number; records: ContactRecord[]; dismissedPairs: string[]; profile: RuleProfile } // state before entry #entryId
interface RedoStep { entryId: number; records: ContactRecord[]; dismissedPairs: string[]; profile: RuleProfile; undo: UndoStep } // state after #entryId, taken when it was undone

interface RuleProfile {
  version: 1; name: string;
  rules: Record<RuleId, { enabled: boolean; severity: 'error' | 'warning' }>;   // all 16 rules
  requiredFields: ContactField[]; minAge: number; maxAge: number;
  likelyThreshold: number; possibleThreshold: number;                          // 0.5 ≤ possible ≤ likely ≤ 1
  nicknames: Record<string, string>;                                           // added to the built-in list
}
```

All fields are strings, as they are in a CSV export; values are interpreted by the rules, not converted on import, so the original text is never lost.

## Duplicate detection

| Stage | Detail |
|---|---|
| Blocking keys | `email`, `phone`, `soundex(last)+date of birth`, `soundex(last)+postal code`, `soundex(last)+first letter of canonical first name`. Blocks larger than 50 are skipped (shared office phone, `info@` email). On the 454-record demo this is ~460 comparisons instead of ~103,000. |
| Name similarity | `0.4 × first + 0.6 × last` Jaro–Winkler; first name counts as identical when both map to the same formal name (Bob/Robert). Swapped first/last is detected when it scores ≥ 0.9 and clearly better. |
| Score | Weighted over fields present in both records: name 0.35, email 0.30, phone 0.20, date of birth 0.15, postal 0.05. Email/phone mismatches count at half weight. |
| Guards | Conflicting date of birth, overall name similarity < 0.75 or first-name similarity < 0.8 → score capped at 0.6 (below the 0.75 threshold). |
| Levels | Default ≥ 0.90 likely, 0.75–0.89 possible; both thresholds come from the rule profile. |
| Grouping | Union–find over pairs; group level = best pair. Dismissed pairs are excluded before scoring. |

## Survivorship (merge) rules

For each field: ignore empty values; for email, phone and date of birth prefer valid values; if all remaining values agree keep it; otherwise take the value from the most recently updated record. The reviewer can override any field.

**Same value, different spelling.** "Agree" compares values by meaning, not by text: `sameValueKey(field, value)` is the cleaned form for fields that have one (phone digits, province code, postal code, ISO date, lower-case email) and otherwise the text in lower case with spaces collapsed. Once the winning value is decided (by agreement or by recency), the merge keeps the spelling of it that passes `isStandardFormat` (the same checks the validation rules use), newest first; if no spelling is standard, the newest. The choice is marked `standardFormat: true`, the editor shows "kept the standard format", and the audit source reads `R0226 (all agree, standard format)`.

```mermaid
flowchart LR
  V[non-empty, valid values<br/>newest first] --> K{one meaning?<br/>sameValueKey}
  K -- yes --> A[rule: all agree]
  K -- no --> N[rule: most recently updated<br/>meaning of the newest value]
  A --> S[spellings of that meaning]
  N --> S
  S --> F{a standard spelling?<br/>isStandardFormat}
  F -- yes --> P[keep newest standard spelling<br/>standardFormat: true if not the newest text]
  F -- no --> Q[keep newest spelling]
```

Before this rule, a merge of a clean record with a newer copy typed in capitals copied "NOAH" over "Noah" (3 of the 45 demo groups), and in the test sample a clean survivor received "9025550123", "Nova Scotia" and "b2g2w5", so merging made the data worse and the fixes had to be applied again. The merged record keeps the **oldest** ID so links from other systems to the original ID still resolve; the other IDs and every changed field are in the audit log.

### Field-level confidence

The survivorship rules always produce *a* value; confidence says how much evidence is behind it, so the reviewer looks at the right fields first. It is computed from the records and the choice, after the rules have run, and never changes the choice.

| Level | When | Example |
|---|---|---|
| high | Every filled record agrees (by `sameValueKey`), only one record has a value, the field is empty everywhere, or the field is newest-wins by definition (`NOT_CONFLICTS`: Last updated, Source) | "(902) 555-0123" and "9025550123" |
| medium | The records disagree, but more than half of them hold the kept value; or the kept value is the only valid one (the others are invalid emails, phone numbers or dates) | "Nursing", "NURSING", "Computer Science" → 2 of 3 |
| low | The records disagree and the kept value won only because it is the newest: half or fewer of the records hold it (a 2–2 tie is low) | "MacDonald" (older) vs "MacDonlad" (newer) |
| reviewed | A person picked the value in the merge editor; it no longer counts against the merge | |

The merge's overall level is the lowest of the decided fields. `toCheck` lists the medium and low fields, lowest first. For medium and low fields, `disagreementHint` looks at the values that were not kept and names the pattern when it can: the first and last names swapped between two records (compared with `nameKey`), a nickname of the same first name (`canonicalFirstName`), or a likely typo (Jaro–Winkler ≥ 0.9 on the letters, text fields only). The merge editor shows a badge and hint per differing field and a summary line; the batch review shows each group's level, "n of m records" per value to check, and can untick the low groups; the audit source adds `; low confidence: 1 of 2 records` (high and reviewed add nothing).

In the demo data most duplicate groups are pairs, and a pair that disagrees can't have a majority, so 38 of the 45 groups are low overall; medium appears in groups of three or more and where one copy has an invalid value.

## Key decisions

| Decision | Why |
|---|---|
| Browser-only, no upload | Contact data is personal information. Processing locally avoids storing it anywhere, and the app deploys as static files. |
| Domain logic framework-free | Business rules are tested without rendering; ~98 % statement coverage of `src/core`. The same code could run in a Node API or a Web Worker. |
| Reducer for every change | One place where data changes, each change audited, easy to test; undo is a wrapper around it rather than logic spread across components. |
| Undo by snapshot, not by replaying inverse operations | Records are immutable, so a snapshot is an array of references (cheap). Inverting a merge by hand would mean rebuilding deleted records; restoring the previous array cannot get it wrong. |
| Undo appends to the audit log | An audit trail that can be rewritten is not an audit trail. The undo entry says what was reversed and when. |
| Ctrl+Z ignored inside form fields | While typing, people expect the browser's text undo, not a data undo. The same applies to the redo shortcuts. |
| Redo by snapshot, cleared by any new change | The redo step keeps the post-change data that undo replaced, so redo is a restore, not a re-run of the action (re-running a merge would need the old choices and could give a different result if anything had changed). Clearing redo on a new change is what makes the restore safe, and it is what people expect from every editor. |
| Redo is a new audit entry, not "un-undo" | The log stays append-only. A change undone and redone twice shows four entries, and `undoStatus` reads the latest one, so the panel always says where the change stands now. |
| Derived data with `useMemo`, not stored | Issues, scores and duplicates can never disagree with the records. |
| Only formatting is auto-fixed | `03/04/2001` could be March or April; a postal code from another province could be a typo in either field. Guessing silently corrupts data, so those wait for a person. |
| Explainable scores | Every duplicate shows its reasons and every merge value shows its rule — a data steward must be able to justify a merge. |
| Blocking + cap on block size | Keeps comparisons near-linear; avoids one shared value creating thousands of pairs. |
| Keep the oldest ID on merge | External systems usually reference the first ID created. IDs are compared by number (`compareIds`), so R9999 is older than R10000. |
| Worker only from 10,000 rows | Below that the analysis takes well under a second and a loading state would only add flicker. Measured on generated files: duplicate detection ~0.9 s at 11,000 rows and ~3.9 s at 28,000 rows (Node 22); in Chromium on the 28,006-row file the page froze for 4.6 s without the worker and the longest frame gap was 100–170 ms with it. |
| Read files of 1 MB+ in a worker, as a stream | Parsing 19 MB on the main thread froze the page for about half a second with no feedback. Streaming gives a real progress figure and a Cancel button, and lets the limit go from 5 MB to 20 MB. Below 1 MB parsing takes a few milliseconds, so the worker's start-up would only add delay. |
| Post the `File`, not its text | A `File` is shared with the worker without copying its bytes; the worker reads it itself. Only the finished records are copied back. |
| Reject non-UTF-8 files | Silently decoding a Windows-1252 export would turn "René" into "Ren�" and then into a validation issue or a bad merge. A clear message with the Excel option to use is better. |
| Cancel by terminating the worker | Simpler and more reliable than a cancel message the worker would have to check between steps; starting a new worker costs milliseconds next to a multi-second analysis. |
| Hide results while a run is pending | Showing the previous results would let someone apply fixes or merge groups computed before their last change. |
| Rule profile is data (JSON), not code | A team can agree on settings, share a file and see exactly what differs. It cannot run code, so importing someone's file is safe. |
| Imported profiles are validated, not trusted | Wrong types, unknown rules and impossible combinations (likely < possible, min age ≥ max age) are reported line by line and nothing is applied; missing keys fall back to defaults so short or older files still load. |
| Preview before apply | Turning a rule off or lowering a threshold changes hundreds of results at once. Showing "236 → 225 issues" first, and applying as one audited, undoable step, keeps that decision deliberate. |
| Severity lives in the profile, not in each check | `DEFAULT_SEVERITY` is the single source; the checks only say *what* is wrong. |
| Bulk merge only where every link is "likely" | Union–find can chain A≈B (likely) and B≈C (possible) into one "likely" group. Merging that in bulk would let one weak link pull a different person in, so such groups are held back for the one-by-one editor. |
| Show what a bulk merge would drop, not just what it keeps | "Newest wins" is right for a phone number but can be wrong for a name (a typo or swapped names in the newer copy). Listing dropped values per group turns a blind bulk action into a quick review. |
| Spelling is chosen after meaning, never instead of it | Format only breaks ties between spellings of the value that already won. A newer, different value ("NURSING" vs "Computer Science") still wins even if badly formatted, because recency is evidence about the person and formatting is not. |
| Pick an existing spelling, don't generate one | If no copy is in the standard format, the merge keeps the newest text instead of calling `normalizeName`. Every merged value can be traced to a record in the audit log, and the existing safe fixes still clean it up visibly. |
| Confidence describes the evidence, it does not vote | Majority voting would be a different survivorship rule, and an old majority is not always right (a person can change program). Keeping the rule and showing "1 of 3 records hold this value" lets the reviewer decide with the facts in front of them. |
| A pair that disagrees is "low", not "medium" | With two records there is no tie-breaker other than recency. Calling that medium would hide exactly the cases (a newer typo, swapped names) the batch review exists to catch. |
| Hints name a pattern, they don't fix it | "Dan and Daniel are forms of the same first name" helps the reviewer choose; switching to the formal name automatically would be a guess about what the person prefers to be called. |
| Low confidence goes into the audit source | Months later, someone checking a bad record can search the audit CSV for "low confidence" and see the merge rested on recency alone. |
| Batch = one action, all or nothing | One audit entry and one undo step, matching how the reviewer thinks about it ("I merged the likely ones"). Partial application on an error would leave a state nobody reviewed. |
| Deterministic demo data | A seeded generator gives identical screenshots and tests, and guarantees no real people. |

## Testing

| Suite | Environment | Covers |
|---|---|---|
| `src/core/__tests__` | Vitest (jsdom) | Parsing, mapping, normalisation, rules, scores, similarity, duplicates, survivorship (incl. 300 generated merges for the standard-format rule), field-level confidence (levels, boundaries, hints, invariants over every demo group), batch-merge planning, reducer + audit, exports, demo data |
| `src/__tests__/App.test.tsx` | React Testing Library | End-to-end user flows with a fixed clock, including the large-file flows with fake analysis and import workers |
| `src/core/__tests__/importCsv.test.ts`, `csv.test.ts` | Vitest | Streaming parser at every split point, UTF-8 pieces, progress, worker protocol |
| `src/__tests__/useAnalysis.test.tsx` | React Testing Library (`renderHook`) | Main thread vs worker, progress, cancellation of stale runs, unmount, fallback on worker errors |
| `e2e/*.spec.ts` | Playwright, Chromium, production build served by `vite preview` | Demo workflow, file import and export downloads, the large demo through the real worker bundle, a 4 MB upload through both real workers, the 20 MB limit, merge confidence in the editor and batch review, phone-width layout; fails on any console error |

The two levels catch different failures. jsdom has no layout engine and no Web Workers, so component tests cannot see a page that scrolls sideways on a phone or a worker file that the build forgot to emit. The browser tests are kept few and broad (one per user journey) and check outcomes that follow from the fixed demo seed (454 records, "records − groups" after a batch merge) rather than every number, so a rule change doesn't break them.

## Possible next steps

- Sort the batch review by confidence, and offer a one-click "swap first and last name" fix when the swap hint fires (it would be a new, audited edit, not part of the merge).
- Send records back from the import worker in batches (or straight to the analysis worker) to remove the remaining ~0.15 s pause on 20 MB files.
