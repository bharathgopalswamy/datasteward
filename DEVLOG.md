# Development log

What changed, why, and what to understand about it. Each entry ends with interview practice questions.

---

## 2026-12-24 — Field-level merge confidence, with hints for swapped names, nicknames and typos

Stacked on PR #10 (standard-spelling survivorship): it uses `sameValueKey` from that PR to count which records hold the same value.

### What changed

| Area | What | Files |
|---|---|---|
| Confidence | New module. `fieldConfidence(choice, records)` rates each merged value **high** (all records agree, only one has a value, empty everywhere, or newest-wins by definition), **medium** (more than half of the records back it, or it is the only valid value), **low** (the newest value won alone; half or fewer hold it) or **reviewed** (picked by hand), with `agreeing` / `filled` counts and a one-line reason. `mergeConfidence` gives the merge's lowest level and the fields to check, lowest first | `src/core/confidence.ts` |
| Hints | `disagreementHint` names the pattern behind a medium/low field: first and last names **swapped** between two records, a **nickname** of the same first name (built-in list), or a **likely typo** (Jaro–Winkler ≥ 0.9, text fields only) | `src/core/confidence.ts` |
| Batch planning | Each candidate carries its `confidence`; each value to check carries `agreeing` / `filled`. `NOT_CONFLICTS` moved to `merge.ts` (it is a survivorship fact, and the move avoids a circular import) | `src/core/batchMerge.ts`, `src/core/merge.ts` |
| Audit | Medium and low values say so in the change's source: `R0002 (most recently updated; low confidence: 1 of 2 records)` | `src/core/store.ts` |
| Merge editor | "Rule and confidence" column: rule, badge ("low confidence · 1 of 3"), hint; a summary line above the table ("Merge confidence: low. Check these 3 fields before merging: …") that updates as the reviewer picks values. Value cells wrap long text so the column fits a laptop screen without sideways scrolling | `src/components/DuplicatesPanel.tsx`, `src/index.css` |
| Batch review | Confidence column per group, "n of m records" and hints under each value to check, "N low confidence" in the toolbar and **Untick low-confidence groups** | `src/components/BatchMergeReview.tsx` |
| Tests | +25 unit/component tests (225 → 250): every level and its boundaries (2–2 tie is low; invalid values make the valid one medium, also when the valid ones agree), reviewed fields don't lower the merge, the three hints and when no hint is given, the audit note, invariants over **every demo duplicate group**; UI: badges, hint, summary, reviewer pick → "reviewed", audit cell, batch column and untick button. +2 Playwright tests (12 → 14) on the production build | `src/core/__tests__/confidence.test.ts`, `src/__tests__/App.test.tsx`, `e2e/merge-confidence.spec.ts`, updated `batchMerge.test.ts`, `merge.test.ts` |
| Docs | README (Merge, Merge all likely, Audit rows; screenshots 20 and 21; testing), ARCHITECTURE (confidence section, 4 decisions, next steps) | `README.md`, `docs/ARCHITECTURE.md`, `docs/screenshots/20-merge-confidence.png`, `docs/screenshots/21-batch-confidence.png` |

### Why
The survivorship rules always return *a* value, and before this change the reviewer saw only the rule name. "Most recently updated" looked the same whether two of three records agreed with it or the newest copy was the only one, and whether the newer value was a real change (new program) or a typo ("MacDonlad"). In the demo, the newest-wins rule keeps a misspelled surname in several groups and keeps first and last names swapped in eight. A data steward needs to know where the evidence is thin before confirming 40 merges at once.

### Key concepts

**Evidence, not a vote.** Confidence counts how many records hold the kept value (by meaning, so "Nursing" and "NURSING" count together) but does not change the value. A majority vote would be another survivorship rule, and an older majority is not automatically right: people do change program. Showing "1 of 3" lets the reviewer decide.

**Why pairs are low.** With two records that disagree there is no majority, only recency. Most demo duplicates are pairs, so 38 of the 45 groups are low overall. That sounds harsh, but those are the merges where a newer typo or a swapped name would be copied in silently.

**Invariants as tests.** Besides examples, one test runs every duplicate group in the demo data and checks rules that must always hold: a value kept only because it is newest is never "high"; when every filled record agrees it is always "high"; a hint only appears on medium or low; the merge is "high" exactly when there is nothing to check.

**A pure function in the core, rendered twice.** `mergeConfidence` knows nothing about React. The editor recomputes it with `useMemo` whenever the reviewer changes a choice, the batch planner computes it once per group, and the reducer uses `fieldConfidence` for the audit note: one definition, three uses.

### Verified
- `npm run lint`, `npm run typecheck`: clean
- `npm test`: 250/250; `confidence.ts` 100 % statements, branches, functions and lines; `src/core` 98.3 % statements, 99.3 % lines
- `npm run build`: succeeds; `npm run test:e2e`: 14/14 (Chromium, production build)
- In Chromium on the demo data: batch review shows 40 likely groups, 33 with values to check, 33 low confidence; group R0081/R0301/R0307 shows medium (First name, 2 of 3) and low (Last name, Program) with the swapped-name hint; the merge table fits at 1280 px without horizontal scrolling

### Practice questions
1. Why does confidence describe the evidence instead of changing which value is kept?
2. Two records disagree on a surname. Why is that "low" and not "medium"? What would you lose by calling it medium?
3. How does `sameValueKey` from the previous PR make the "2 of 3" count correct?
4. What does the invariant test over the demo data protect against that the example tests don't?
5. Why write "low confidence: 1 of 2 records" into the audit log, and why nothing for high confidence?
6. The swapped-name hint fires. Why doesn't the tool just swap the names back automatically?

---

## 2026-12-22 — Merges keep the standard spelling of a value ("Noah", not "NOAH")

### What changed

| Area | What | Files |
|---|---|---|
| Survivorship | Values are compared by **meaning**: `sameValueKey` uses the cleaned form where a field has one (phone digits, province code, postal code, ISO date, lower-case email) and otherwise ignores case and extra spaces. After the winning value is decided (all agree, or most recently updated), the merge keeps the spelling that passes `isStandardFormat`, newest first; if none does, the newest. Such choices carry `standardFormat: true` | `src/core/merge.ts` |
| Batch review | "Values to check" no longer lists another spelling of the kept value (e.g. "902.555.0123" when "(902) 555-0123" is kept) | `src/core/batchMerge.ts` |
| Audit | The field change's source says so: `R0226 (all agree, standard format)` | `src/core/store.ts` |
| UI | Merge editor Rule column adds "kept the standard format" under the rule | `src/components/DuplicatesPanel.tsx` |
| Tests | +33 (192 → 225): key and format checks for every field type (table-driven, and checked against the validation rules), Noah/NOAH, phone/province/postal spellings, newest value still wins over a better-formatted different value, no standard spelling → newest, several standard spellings → newest of them, audit source, batch "values to check", the three demo groups, 300 generated merges (kept value always comes from a record, marked values are always standard, record order doesn't matter), and the editor note in the UI | `src/core/__tests__/merge.test.ts`, `src/__tests__/App.test.tsx` |
| Docs | README (Merge row, screenshot 19, testing), ARCHITECTURE (rule, flowchart, 2 decisions) | `README.md`, `docs/ARCHITECTURE.md`, `docs/screenshots/19-merge-standard-format.png` |

### Why
"Most recently updated" was applied to text, not meaning. In the demo data, R0300 ("NOAH", updated 23 March) won over R0226 ("Noah", 13 March), so merging copied the capitals onto a clean record. The same happened in 3 of the 45 demo groups (Noah, Leah, Omar). In the test sample it was worse: a clean survivor received "9025550123", "Nova Scotia" and "b2g2w5" from its newer copy, so merging made the data less clean and the safe fixes had to be applied again.

### Key concepts

**Meaning vs spelling.** Two values are the same if they mean the same thing: "(902) 555-0123" and "902.555.0123" are one phone number. The merge first decides *which value* survives (agreement, else recency), then *how to write it*. Formatting is only a tie-breaker between spellings of the winning value; it never beats a newer, different value, because recency says something about the person and formatting doesn't.

**One definition of "standard".** `isStandardFormat` reuses the normalisers the validation rules use, and a test checks that a value is standard exactly when the rules raise no formatting issue for it. If a rule changes, the merge follows.

**Choose, don't invent.** When no copy is standard ("noah" and "NOAH"), the merge keeps the newest text instead of generating "Noah". Every merged value can be traced to a record in the audit log; the safe fixes then clean it up as a separate, visible step.

**Property-based testing (lightweight).** Besides examples, a test generates 300 random merges from a few spellings and checks rules that must always hold: the kept text exists in the record it is attributed to, anything marked standard really is, and shuffling the records doesn't change the result.

### Verified
- `npm run lint`, `npm run typecheck`: clean
- `npm test`: 225/225; `src/core` 98.1 % statements, 99.3 % lines; `merge.ts` 100 % lines
- The new tests fail against the previous code (28 failures)
- `npm run build`: succeeds; `npm run test:e2e`: 12/12
- Production build in Chromium: demo group R0226/R0300 proposes "Noah" with "kept the standard format"; no console errors. Batch review still offers 40 likely groups, 33 with values to check (the demo's spelling-only differences were already excluded there, case-insensitively)

### Practice questions
1. Why decide the winning value before choosing its spelling, instead of preferring well-formatted values outright?
2. "Nova Scotia" and "NS": why compare them by a key instead of by text, and which fields can't have such a key?
3. Why keep "NOAH" rather than generate "Noah" when no record has the standard spelling?
4. How does the test that compares `isStandardFormat` with the validation rules protect you when a rule changes?
5. What does the 300-merge generated test check that the example tests don't?
6. The audit log says `R0226 (all agree, standard format)`. Why record that instead of just the new value?

---

## 2026-12-16 — Redo (Ctrl+Shift+Z / Ctrl+Y), with an append-only audit trail

### What changed

| Area | What | Files |
|---|---|---|
| Reducer | New `redo` action and `redoStack`. `undo` now also saves a `RedoStep` (the data just after the change it reverses, plus the undo step it removed). `redo` restores that data, puts the undo step back so the change can be undone again, and appends a `redo` audit entry (`redoes: <id>`, the original field/setting changes, "removed R0300 again"). Any new change that actually changes something clears the redo list; `import` and `reset` clear it too | `src/core/store.ts`, `src/core/types.ts` |
| Audit status | `undoStatus(audit)`: for each change, the latest undo or redo pointing at it decides whether the panel shows "Undone by #N" (struck through) or "Redone by #N" | `src/core/store.ts`, `src/components/AuditPanel.tsx` |
| UI | **Redo** button next to Undo; its label says what it will redo ("Redo: Merged R0300 into R0226"). Shortcuts Ctrl+Shift+Z / ⌘⇧Z and Ctrl+Y, ignored while typing in a field (same rule as Ctrl+Z) | `src/App.tsx` |
| Tests | +15 unit/component tests (151 → 166): redo of fixes, merges, batch merges and rule profiles; several steps in order; undo again after redo; redo cleared by a new change but not by a no-op; cleared on import/reset; audit CSV rows; **600 random edits/undos/redos compared with a simple history model** (including the 50-step limit); button, both shortcuts and "forgotten after a new change" in the UI. The Playwright demo workflow now also redoes the safe fixes with the keyboard shortcut | `src/core/__tests__/store.test.ts`, `src/core/__tests__/batchMerge.test.ts`, `src/__tests__/App.test.tsx`, `e2e/demo-workflow.spec.ts` |
| Docs | README (feature row, screenshot 18, testing, limitation removed), ARCHITECTURE (redo design, data model, 2 decisions) | `README.md`, `docs/ARCHITECTURE.md`, `docs/screenshots/18-audit-redo.png` |

### Key concepts

**Two stacks.** Undo history is a stack of "before" snapshots. When you undo, the change doesn't disappear: it moves to a second stack, together with the "after" data. Redo moves it back. This is the same model every text editor uses.

**Why a new change clears redo.** After undoing a merge and then fixing a phone number, "redo the merge" would mean applying it to data it was never reviewed against. Editors solve this by dropping the redo list as soon as you make a new change (a new branch of history). That rule is also what makes redo safe to implement as a plain restore: between an undo and its redo only undo/redo can happen, so the saved "after" data is still exactly right. A click that changes nothing (editing a value to the same value) returns the same state object, so it doesn't throw the redo list away.

**Redo restores, it does not re-run.** Re-running a merge would need the reviewer's field choices again and could produce something different. Restoring the snapshot gives back exactly what was there. Records are immutable, so the snapshot is just an array reference (no copying).

**The audit log is still append-only.** Redo is a new entry, not the deletion of the undo entry. A change undone and redone twice has four entries after it; the panel reads the latest one to say where the change stands now.

**Testing against a model.** Hand-written cases cover the obvious sequences. To cover the strange ones, a test runs 600 random edits, undos and redos (fixed seed, so it is repeatable) and after each step compares the app with a ten-line model: a list of values and a pointer. The first half is mostly edits, so the history hits the 50-step limit; the second half is mostly undos, so it also tries undo with nothing left. Writing the model exposed one thing to get right: when the 50-step limit drops the oldest step, the model must drop it too.

### What was verified
- `npm run lint` ✅ · `npm run typecheck` ✅ · `npm test` 166/166 ✅ (core 97.5 % statements, `store.ts` 100 % lines) · `npm run build` ✅ · Playwright 10/10 against the production build ✅.
- Production build in Chromium: demo data → merge → undo → redo; audit log shows the redo entry, "Redone by #4" and no console errors (screenshot 18).

### Practice questions
1. Why does making a new change clear the redo list? What would go wrong if it didn't?
2. Redo restores a saved snapshot instead of running the action again. Why is that safe here, and when would it not be?
3. How does the audit log show that a change was undone and then redone, without editing earlier entries?
4. What is model-based (property-style) testing, and what did comparing against a simple history model check that single examples wouldn't?
5. Why are Ctrl+Z and Ctrl+Shift+Z ignored while the cursor is in a text field?
6. The undo history keeps 50 steps. What happens to redo when an old step is dropped?

---

## 2026-12-14 — Large CSV files read in a Web Worker, as a stream (limit 5 MB → 20 MB)

### What changed

| Area | What | Files |
|---|---|---|
| Core | `CsvParser`: the RFC 4180 parser now accepts text in pieces and returns rows as they complete; a quote, doubled quote or CRLF split between pieces is handled. `parseCsv` uses it, so there is still one implementation | `core/csv.ts` |
| Core | `importCsvFile` / `importCsvStream`: read a file's bytes as a stream, decode UTF-8 (a letter split between pieces is joined; a non-UTF-8 file is rejected with the Excel option to use), parse, build records + "Ignored columns" note, report progress (whole percents, bytes, rows). `handleImportRequest`: the worker protocol (id-tagged progress → result or error) | `core/importCsv.ts` |
| Worker | `import.worker.ts`: connects `onmessage` to `handleImportRequest`; bundled as its own file (~4 kB) | `import.worker.ts` |
| Hook | `useCsvImport`: files under 1 MB read on the main thread with the same code; from 1 MB a worker; Cancel terminates it; answers to an older request or after Cancel are ignored; if the worker fails, the file is read on the main thread with a notice | `useCsvImport.ts` |
| UI | Reading panel: file name, progress bar, "10.0 of 18.4 MB · 69,997 rows so far · read in the background", Cancel. File picker and demo buttons disabled while reading. Size limit 5 MB → 20 MB | `components/ReadingStatus.tsx`, `components/ImportPanel.tsx`, `App.tsx`, `index.css` |
| Tests | +26 unit/component (177 total): parser split at every position / one character at a time, CRLF across pieces, BOM only at the start; streamed import at several piece sizes, accented letters, non-UTF-8, progress, protocol; App with a fake import worker (7). +2 Playwright (12 total): a 4.2 MB upload through both real workers; >20 MB refused | `core/__tests__/csv.test.ts`, `core/__tests__/importCsv.test.ts`, `__tests__/App.test.tsx`, `test/fakeImportWorker.ts`, `e2e/large-upload.spec.ts` |
| Docs | README (import row, screenshots 16–17, testing, structure, limitations), ARCHITECTURE (import-worker sequence diagram, measurements, 3 decisions) | `README.md`, `docs/ARCHITECTURE.md` |

### Key concepts

**Why a worker for reading, when analysis already had one.** JavaScript in a page runs on one thread that also paints the screen. Reading and parsing a CSV on that thread means nothing moves until it finishes: in Chromium the longest pause was 117 ms for 4.2 MB, 383 ms for 10 MB and 517 ms for 19 MB, with no progress shown. In the worker, the page keeps painting, shows how far it has got, and can cancel.

**Streaming and chunk boundaries.** `file.stream()` gives the bytes in pieces (often 64 KB). A piece can end anywhere: in the middle of `"said ""hi"""`, between `\r` and `\n`, or in the middle of `é` (two bytes in UTF-8). The `TextDecoder` with `stream: true` keeps half a character until the next piece. `CsvParser` keeps its own state between pieces, and two cases need a look-ahead it doesn't have yet: a `"` at the end of a piece (is it `""` or the closing quote?) and a `\r` at the end (is a `\n` coming?). Both are remembered as flags and decided by the next piece. The test that proves it splits a tricky sample at every position and checks the result equals parsing it whole.

**Posting a File to a worker.** `postMessage` copies most data (structured clone), but a `File` is a handle to data the browser holds, so the worker gets access to the same bytes without a copy. The records coming back *are* copied; that copy is most of the pause that remains (about 0.15 s at 19 MB).

**Same code on both paths.** Small files use exactly the same `importCsvFile` on the main thread, so records, notes and error messages can't differ by file size. The unit tests drive the real `handleImportRequest` through a fake worker; the Playwright test proves the real worker file is in the build and the records arrive intact (row count = records generated).

**Rejecting non-UTF-8.** A `TextDecoder` with `fatal: true` throws on invalid bytes instead of inserting `�`. A CRM export saved from old Excel as Windows-1252 would otherwise turn "René" into "Ren�", which then shows up as a name issue or prevents a duplicate match. The message tells the person to save as "CSV UTF-8".

### Verified

- `npm run lint` ✅ · `npm run typecheck` ✅ · `npm test` 177/177 ✅ (core: 98.0 % statements, 99.2 % lines) · `npm run build` ✅ (`import.worker-*.js` 4.3 kB)
- `npx playwright test` 12/12 ✅ (new: 4.2 MB upload read by the real import worker and analysed by the real analysis worker, all 28,006 rows become records; 20 MB + 1 byte refused)
- Measured in Chromium on the production build with generated demo files (longest gap between animation frames from choosing the file to results shown; two runs after, one before with the old 5 MB limit lifted): 4.2 MB 117 → 17–33 ms; 10 MB 383 → 50–67 ms; 19 MB 517 → 133–150 ms. Time to the tabs is slightly longer with the worker (4.2 MB: 0.23–0.26 s → 0.33–0.38 s).
- Screenshots 16 (desktop) and 17 (390 px; page width 390 px, no sideways scroll) taken while a 19 MB file was being read.
- Not measured: very slow devices, Firefox/Safari (Playwright runs Chromium only).

### Interview practice

1. Why did you move CSV parsing into a Web Worker when parsing a 4 MB file only took about 100 ms?
2. A file is read in 64 KB pieces. What can go wrong at a piece boundary, and how does your parser handle a quote at the very end of a piece?
3. What is copied and what is shared when you `postMessage` a `File` to a worker? Where does the remaining pause come from?
4. How do you make sure the worker path and the main-thread path give the same result?
5. Why reject non-UTF-8 files instead of decoding them as best you can?
6. How does Cancel work, and what stops a result that was already on its way from being shown?

---

## 2026-12-08 — Browser smoke tests in CI (Playwright) + phone-width fix they found

### What changed

| Area | What | Files |
|---|---|---|
| Tests | 10 Playwright tests in real Chromium against the **production build** (`vite build` + `vite preview`): demo workflow (overview, safe fixes + undo, batch merge with one group unticked + undo, cleaned/audit CSV downloads, start over); file import through the file picker (column mapping, "Ignored columns: Notes", one duplicate group from two formatting variants, formula-safe export, headers-only and no-name-column files rejected with a message); large demo (~28,000 records) through the **real** Web Worker; every tab at 390 px with no sideways page scroll. A shared fixture fails any test that logs a console error or throws | `e2e/*.spec.ts`, `e2e/fixtures.ts`, `playwright.config.ts` |
| CI | Second job `e2e`: installs Chromium, runs `npm run test:e2e`; on failure uploads the HTML report and traces (7 days) | `.github/workflows/ci.yml` |
| Bug fix | On a phone the Issues tab made the whole page 878 px wide. Cause: the visually hidden "Actions" column header (`.sr-only`, `position: absolute`) escaped the table's scroll box because the box was not its containing block. `.table-wrap` now has `position: relative`. Also: the Rule filter select can no longer be wider than the screen | `src/index.css` |
| Config | `npm run test:e2e`; Vitest only collects `src/**/*.test.ts(x)`; e2e code type-checked through its own `tsconfig.e2e.json`; Playwright output git-ignored | `package.json`, `vite.config.ts`, `tsconfig*.json`, `.gitignore` |
| Docs | README (commands, testing, stack, structure, phone screenshot), ARCHITECTURE (testing levels), refreshed `01-import.png` (shows **Load large demo**), new `15-mobile-issues.png` | `README.md`, `docs/ARCHITECTURE.md`, `docs/screenshots/` |

### Key concepts

**Unit tests vs browser tests.** The 151 Vitest tests run in jsdom: a fake browser with a DOM but no layout and no Web Workers. They are fast and precise about business rules. They can't tell whether the page fits a phone or whether the worker file is in the build. Playwright drives a real Chromium, so it can. The browser tests are few and broad (one per user journey); the detailed rule checks stay in the unit tests.

**Why test the production build.** `vite dev` serves source files one by one; `vite build` bundles, minifies and emits the worker as its own file (`analysis.worker-*.js`). A user only ever gets the build, so that is what the tests load. The large-file test listens for the browser's `worker` event and checks that the worker script actually started, and that the "Background processing is not available" fallback message never appears.

**Stable assertions on generated data.** The demo comes from a fixed seed, so 454 records is stable. Counts that depend on today's date (age rules) are not hard-coded; the tests read them from the screen and check relationships instead: after merging *g* groups containing *r* records the file has 454 − (r − g) records; undo brings back 454.

**The bug the phone test found.** An absolutely positioned element is placed relative to its nearest *positioned* ancestor. A scroll box (`overflow-x: auto`) only clips children whose containing block is inside it. The hidden "Actions" header had no positioned ancestor inside the table box, so it was laid out at the table's far right (x ≈ 870 px) and stretched the page. Adding `position: relative` to `.table-wrap` keeps it inside the scroll box. The test failed before the fix (488 px of overflow) and passes after.

**Console errors fail the test.** A smoke test should catch a broken bundle even if the screen looks right, so a Playwright fixture records `console.error` and uncaught exceptions and asserts the list is empty after each test.

### Verified

- `npm run lint` ✅ · `npm run typecheck` ✅ (now includes `e2e/`) · `npm test` 151/151 ✅ · `npm run build` ✅
- `CI=1 npx playwright test`: 10/10 ✅ in ~11 s (large demo ~4.3 s). The phone-width test failed before the CSS fix (Issues tab: 488 px wider than the screen) and passes after.
- Measured at 390 px after the fix: page width 390 px on every tab; the issue table (895 px) scrolls inside its own box.

### Interview practice

1. What can a Playwright test catch that a React Testing Library test in jsdom cannot? Give two examples from this project.
2. Why do the browser tests run against `vite build` + `vite preview` rather than the dev server?
3. How do you keep end-to-end tests from breaking every time a validation rule changes?
4. The page overflowed on phones because of a visually hidden table header. Explain why `position: relative` on the scroll container fixed it.
5. Why does the test suite fail on any console error, even when the assertions pass?
6. How would you debug a Playwright test that fails only in CI?

---

## 2026-12-04 — v0.2: large files analysed in a Web Worker

### What changed

| Area | What | Files |
|---|---|---|
| Core | `analyze(input, onProgress)`: issues, quality report, import-time score and duplicate groups in one function with step-by-step progress. `handleAnalysisRequest(request, post)`: what the worker does with one message (result or error, tagged with the request id). `findDuplicatePairs` takes an optional `onProgress(done, total)` | `core/analysis.ts`, `core/duplicates.ts` |
| Worker | Three-line worker entry that connects `onmessage` to `handleAnalysisRequest`; Vite bundles it as its own file (`analysis.worker-*.js`, 12 kB) | `analysis.worker.ts` |
| Hook | `useAnalysis`: under 10,000 rows runs `analyze` directly; from 10,000 rows starts a worker, reports progress, terminates the worker when the input changes or the component unmounts, ignores answers with an old id, and falls back to the main thread if the worker fails | `useAnalysis.ts` |
| UI | Progress panel ("Analysing 28,006 records… Comparing records for duplicates. 21%") in place of Overview/Issues/Duplicates/Export while a run is pending; tab counts show "…". Rules and Audit log stay usable. The Rules preview runs through the same hook, and **Apply changes** waits for the preview. **Load large demo (~28,000 records)** button on the import screen | `components/AnalysisStatus.tsx`, `App.tsx`, `components/RulesPanel.tsx`, `components/ImportPanel.tsx`, `index.css` |
| Bug fix | Record IDs were sorted as text, so in files with 10,000+ rows `R10000` sorted before `R9999` and a merge kept the newer record's ID instead of the first-imported one. New `compareIds` orders by number; used for the survivor, group order and tie-breaks | `core/merge.ts`, `core/duplicates.ts` |
| Tests | +24 (151 total): `analyze` matches the separate steps, baseline score, dismissed pairs, progress order, structured clone, errors; worker protocol; IDs past R9999 through a real batch merge; hook with a fake worker (7); App large-file flow (4) | `core/__tests__/analysis.test.ts`, `__tests__/useAnalysis.test.tsx`, `__tests__/App.test.tsx`, `test/fakeWorker.ts` |
| Docs | README (feature, screenshots 13–14, tests, structure, limitations), ARCHITECTURE (sequence diagram, *Large files* section, 4 decisions) | `README.md`, `docs/ARCHITECTURE.md` |

### Key concepts

**Why a worker at all.** JavaScript in a page runs on one main thread, which also handles clicks, scrolling and drawing. While a long function runs, nothing else happens: the page freezes. Duplicate detection on 28,006 rows takes several seconds. A Web Worker is a second thread with no access to the page; you send it data with `postMessage` and it sends results back the same way. The page keeps drawing while the worker works.

**Why only from 10,000 rows.** Measured on generated files (Node 22): duplicate detection ~0.9 s at 11,206 rows and ~3.9 s at 28,006 rows; validation ~0.1 s. The demo's 454 rows take ~10 ms, so a loading state there would only flicker. Below the threshold nothing changed.

**Same code in both places.** The worker file only forwards messages; the logic is `handleAnalysisRequest` in `src/core`, which has no browser APIs. Tests use a `FakeWorker` that calls the same function when the test says so, which lets a test look at the page "mid-run" without timing tricks.

**Cancelling.** If the reviewer clicks Undo while the worker is still comparing, the old answer is useless. The hook's effect cleanup calls `worker.terminate()`, which stops the thread at once, and a new worker starts for the new input. Each request also carries an id, and an answer with an old id is ignored: two independent guards against showing stale results.

**Not showing stale results.** While a run is pending the result tabs show the progress panel instead of the previous results. Otherwise someone could click "Apply 4 safe fixes" based on issues computed before their last change.

**The ID bug the big file exposed.** IDs are `R0001`…`R9999`, then `R10000`. A plain `sort()` compares text, character by character, so `"R10000" < "R9999"` (because `1 < 9`). The survivor of a merge is "the oldest record", picked as the first ID after sorting, so it was wrong for any group spanning row 9,999 and row 10,000+. `localeCompare(b, 'en', { numeric: true })` compares the digits as numbers.

### Verified

- `npm run lint` ✅ · `npm run typecheck` ✅ · `npm test` 151/151 ✅ (core coverage ~97 % statements, `analysis.ts` 100 %) · `npm run build` ✅ (worker emitted as its own chunk).
- Chromium (Playwright) on the production build (`vite preview`), 1280 px:
  - **Load large demo** (28,006 records) and a 4.2 MB generated CSV uploaded through the file input: progress panel shown, Audit log opened mid-run in 44–72 ms, results after ~5 s, no console errors.
  - Longest gap between animation frames: **100–167 ms with the worker** vs **4,600 ms** for the same CSV with `Worker` removed from the page (main-thread fallback). Counts were identical either way (13,616 issues, 2,805 groups for the uploaded file).
  - Apply safe fixes → worker re-runs (13,385 → 2,563 issues on the large demo) → Undo → back to 13,385.
  - 390 px: no horizontal scroll; Rules tab: "Updating the preview… 0%" with **Apply changes** disabled, then "Issues: 13385 → 12983", Apply enabled.

### Interview practice

1. Why does a long-running function freeze a web page, and how does a Web Worker help? What can't a worker do?
2. How do you cancel work that is already running in a worker, and why did you choose `terminate()` over a cancel message?
3. Why does the UI hide the previous results while a new analysis is running instead of showing them?
4. How did you test worker code without a real browser worker?
5. Why did `["R9999", "R10000"].sort()` give the wrong order, and what was the impact on merges?
6. Why is the worker only used from 10,000 rows? How did you pick the number?

---

## 2026-12-03 — v0.2: "merge all likely groups" with a review step

### What changed

| Area | What | Files |
|---|---|---|
| Planning | `planBatchMerge(groups, records)` returns the likely groups that can be merged in bulk, each with the proposed merge (same `proposeMerge` survivorship rules as the editor), the surviving ID and the **values to check**: fields where records disagree and the newest value was picked (excluding `updatedAt` and `source`). `isLikelyConnected` holds back groups where a record is joined only by a "possible" link | `core/batchMerge.ts` |
| Reducer | New `mergeBatch` action: all-or-nothing (missing record or overlapping groups → no change), one `batch-merge` audit entry, one undo step. The single `merge` action now shares a `mergeInto` helper with it. Summary names the first 5 merges then "and N more"; each change's source names its merge (`R0226 ← R0300 (most recently updated)`) | `core/store.ts`, `core/types.ts` |
| UI | **Merge all likely (N)…** on the Duplicates tab opens a review list: checkbox per group, names and IDs, match %, values to check. Select all / none / "Untick groups with values to check"; confirm button shows the group and record count; Cancel changes nothing. Audit panel label "Batch merge" | `components/BatchMergeReview.tsx`, `components/DuplicatesPanel.tsx`, `components/AuditPanel.tsx`, `App.tsx`, `index.css` |
| Tests | +14 (127 total): likely-connectivity, planning and conflicts, stale groups, reducer merge/undo/all-or-nothing/summary, audit CSV rows, the whole demo dataset, two UI flows | `core/__tests__/batchMerge.test.ts`, `__tests__/App.test.tsx` |
| Docs | README (feature, screenshots 11–12, tests), ARCHITECTURE (flow step 7, component, 3 decisions) | `README.md`, `docs/` |

### Key concepts

**Why not just merge every "likely" group?** Grouping uses union–find: if A≈B is likely and B≈C is only possible, all three land in one group labelled "likely" (the group takes its best pair). Merging that in bulk could absorb a different person through the weak link. So a group qualifies only if the likely pairs *alone* connect every record. `isLikelyConnected` checks this by starting at one record and repeatedly adding any record joined to a reached one by a likely pair.

**What the reviewer actually needs to see.** On the demo data all 40 likely groups qualify, and 33 have at least one value the merge would drop. Most are harmless, but some are not: one copy has first and last names swapped, or a different program. "Newest wins" would keep whichever was typed last. Listing those values per group turns a blind bulk action into a two-minute review, and "Untick groups with values to check" leaves only the 7 groups where nothing is lost.

**All or nothing.** The reducer merges into a working copy and returns the original state if any merge can't be applied. A half-applied batch would be a state nobody reviewed.

**One entry, one undo.** The reviewer made one decision, so the log has one entry and Undo reverses it in one step. The existing undo wrapper does this automatically: `mergeBatch` is added to the undoable actions and the snapshot is taken before it.

### Verified
- `npm run lint`, `npm run typecheck`: clean
- `npm test`: 127/127; `batchMerge.ts` 100 % lines, `store.ts` 100 % lines; core overall ≈ 97 % statements
- `npm run build`: succeeds
- Production build in Chromium with the demo data: "Merge all likely (40)…" → "40 of 40 groups selected · 33 with values to check"; unticking those leaves "Merge 7 groups (14 records)"; merging all 40 (81 records → 40) left 5 duplicate groups and one "Batch merge" audit entry with 52 field changes; Undo brought back 45 groups. 390 px: no horizontal page scroll (the table scrolls inside its box); no console errors. Screenshots 11 and 12 from that run.

### Practice questions
1. Why can a group labelled "likely" still be unsafe to merge automatically, and how do you detect it?
2. Why does the batch merge write one audit entry instead of one per group? What does the audit CSV do to keep it traceable?
3. What does "all or nothing" mean in the reducer, and why is it better than skipping the group that fails?
4. Survivorship picks the newest value. When is that wrong, and how does the review step handle it?
5. How did adding batch merge to undo require almost no new undo code?

---

## 2026-12-02 — v0.2: configurable rule profile (JSON import/export)

### What changed

| Area | What | Files |
|---|---|---|
| Rule profile | New `RuleProfile` type: on/off and severity for all 16 rules, required fields, age range, "likely"/"possible" thresholds, extra nicknames. `DEFAULT_PROFILE` reproduces v0.1 behaviour exactly. `parseProfile` validates untrusted JSON (types, unknown rules/fields, likely ≥ possible, min age < max age, letters-only nicknames) and fills missing keys with defaults; `serializeProfile` writes stable, readable JSON; `diffProfiles` lists changed settings in plain words | `core/profile.ts` |
| Validation | `validateRecord/validateAll` take a profile: disabled rules are skipped, severity comes from the profile, required fields and age range too. Checks no longer hard-code severities | `core/rules.ts` |
| Matching | `findDuplicatePairs` takes thresholds and nicknames; team nicknames are checked before the built-in list | `core/duplicates.ts`, `core/similarity.ts` |
| Reducer | `profile` in state; `setProfile` action writes a `profile` audit entry with one line per changed setting; undoable (snapshot now includes the profile); kept across import and "Start over"; the import entry names the profile in effect | `core/store.ts`, `core/types.ts` |
| UI | New **Rules** tab: edit a draft, live preview of issue/duplicate counts (overall and per rule), Apply/Discard, invalid settings block Apply with reasons, import/export JSON, load defaults. Overview shows the active profile with a "Change rules" link. Audit panel shows setting changes | `components/RulesPanel.tsx`, `App.tsx`, `components/OverviewPanel.tsx`, `components/AuditPanel.tsx`, `index.css` |
| Export | Audit CSV has one row per changed setting | `core/exporters.ts` |
| Tests | +24 (113 total): profile rules/severity/required/age, thresholds and nicknames in matching, JSON parse/round-trip/rejections, diff, reducer apply/no-op/undo/kept on import, audit CSV, three UI flows | `core/__tests__/profile.test.ts`, `core/__tests__/store.test.ts`, `__tests__/App.test.tsx` |
| Docs | README (feature, file format, screenshots 09–10), ARCHITECTURE (flow, data model, decisions) | `README.md`, `docs/` |

### Key concepts

**Configuration as data.** The rules a team agrees on (is a missing phone an error? is 0.85 "likely"?) are policy, not code. Putting them in a JSON file means they can be reviewed, emailed and versioned, and someone else's file can be loaded without running anything from it.

**Validate input at the boundary.** An imported profile is untrusted, like a CSV. `parseProfile` starts from the defaults, copies only known keys with the right types, then runs the same `profileErrors` check the editor uses — so a file and the form can never disagree about what is valid. If anything is wrong, nothing is applied and every reason is shown.

**Backward compatibility.** Every new parameter defaults to `DEFAULT_PROFILE`, so all 89 earlier tests passed unchanged before any new test was written. A `version` field lets a future format change migrate old files instead of misreading them.

**Draft → preview → apply.** The editor never touches real state while you type. It runs the same pure functions on the draft to show "Issues: 236 → 225". Apply is one reducer action: one audit entry, one undo step.

**Why severity moved out of the checks.** Before, each check wrote `'error'` or `'warning'` inline. Now the check says *what* is wrong and the profile says *how much it matters* — one source of truth (`DEFAULT_SEVERITY`) instead of sixteen.

### Verified
- `npm run lint`, `npm run typecheck`: clean
- `npm test`: 113/113; `profile.ts` ≈ 92 % statements, `rules.ts` 98 %, `store.ts` 98 %, `duplicates.ts` 100 %
- `npm run build`: succeeds
- Production build in Chromium with the demo data: named the profile, turned `whitespace` off, made `phone-format` an error, set "likely" to 0.85, added `raj = rajesh` → preview "Issues 236 → 225 (33 → 78 errors)"; applied; audit entry listed the 5 settings. 390 px width: no horizontal scroll. Screenshots 09 and 10 from that run.

### Practice questions
1. Why is the rule profile a JSON file and not code? What can't it express?
2. How does `parseProfile` treat a file with a missing key, an unknown rule, and `"likelyThreshold": "high"`? Why handle them differently?
3. Making `phone-format` an error took the demo from 33 to 78 errors while total issues went down. Explain.
4. Why is the profile kept when you import a new file, while the undo history is cleared?
5. How did you make sure adding profiles didn't change existing behaviour?
6. Why does the "since import" score get recalculated when the profile changes?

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
