# DataSteward — CRM data-quality workbench

[![CI](https://github.com/bharathgopalswamy/datasteward/actions/workflows/ci.yml/badge.svg)](https://github.com/bharathgopalswamy/datasteward/actions/workflows/ci.yml)

DataSteward checks, cleans and de-duplicates contact and applicant exports from a CRM or student information system — the kind of file an admissions, advancement or sales-operations team exports every week. It runs entirely in the browser: the file is never uploaded anywhere.

It was built around a real problem in admissions work: the same prospective student enters the CRM several times (web form, campus tour, education fair, phone call), each time slightly differently — "Bob" vs "Robert", a typo in the surname, a work email instead of a personal one, a phone number typed without punctuation, "Nova Scotia" instead of "NS". Those records split communication history, inflate funnel reports and send duplicate emails.

![Quality overview of the demo dataset](docs/screenshots/02-overview.png)

## What it does

| Step | Feature |
|---|---|
| **Import** | CSV upload or drag-and-drop, up to **20 MB** (RFC 4180, quoted commas/line breaks, Excel BOM; files that aren't UTF-8 are rejected with a hint instead of showing garbled names). Files over **1 MB** are read and parsed in a **Web Worker** as a stream, with a progress bar (MB read, rows so far) and a **Cancel** button. Columns are mapped automatically from common CRM header names ("Email Address", "Mobile", "Birthdate", "Lead Source", …); unrecognised columns are listed. |
| **Validate** | 16 rules: required fields, email, North American phone numbers, Canadian postal codes (including letters Canada Post never uses), postal code region vs. province, province names and aliases, dates of birth (future, implausible, **ambiguous day/month order**), name capitalisation, stray spaces. |
| **Score** | Each record gets a quality score (100 − 25 per error − 5 per warning); the dashboard shows the average, clean records, records with errors, issues by rule and field completeness. |
| **Fix safely** | One click applies only formatting fixes that cannot change meaning (e.g. `9025550123` → `(902) 555-0123`, `b2g2w5` → `B2G 2W5`, `Nova Scotia` → `NS`). Anything that needs judgement — an invalid email, `03/04/2001`, a postal code from another province — is left for a person and can be edited inline. |
| **Find duplicates** | Fuzzy matching with Jaro–Winkler name similarity, nicknames (Bob → Robert), swapped first/last names, email, phone, date of birth and postal code. Blocking keeps it fast; overlapping matches are grouped with union–find. Results are "likely" (≥ 90 % by default) or "possible" (75–89 %), each with the reasons; both thresholds are configurable. |
| **Merge** | Side-by-side merge editor with proposed survivor values (agreed value → only valid value → most recently updated) that the reviewer can override field by field, or "Not the same person". When the records hold the **same value written differently** ("NOAH" / "Noah", "9025550123" / "(902) 555-0123", "Nova Scotia" / "NS"), the spelling already in the standard format is kept, even if it is on the older record, and the Rule column says "kept the standard format". Every differing field shows a **confidence** badge: *high* (the records agree, or only one has a value), *medium* (more than half the records back the kept value, or it is the only valid one), *low* (the newest value won on its own) or *reviewed* (picked by hand), with how many records hold the kept value ("1 of 3") and, where it can tell, what the disagreement looks like: **first and last names swapped**, a **nickname** ("Dan" / "Daniel") or a **likely typo** ("MacDonald" / "MacDonlad"). A line above the table names the fields to check. Confidence never changes which value is kept; it tells the reviewer where to look. |
| **Merge all likely** | **Merge all likely (N)…** on the Duplicates tab opens a review list of every "likely" group with the merge the survivorship rules propose. Values the merge would drop because the records disagree (a different program, a typo in one surname, first and last names swapped in one copy) are listed for each group under "Values to check". Each group has a merge confidence (its lowest field), each value to check says how many records back it, with the same swap/nickname/typo hints. The reviewer can untick any group, untick every group with values to check, or untick only the **low-confidence** groups, then confirms. The batch is **one audit entry and one undo step**, and the audit CSV tags each field change with the merge it belongs to. A likely group that also holds a record joined only by a weaker "possible" match is never merged in bulk; it is left for the one-by-one editor. |
| **Undo & redo** | **Undo** in the header (or Ctrl+Z / ⌘Z outside text fields) reverses the last fix, edit, merge, rule-profile change or "not the same person" decision — up to 50 steps. A merged record comes back with its original values. **Redo** (Ctrl+Shift+Z / ⌘⇧Z or Ctrl+Y) puts an undone change back exactly as it was, in the order the changes were made; making a new change after an undo clears what could be redone, as in a text editor. Both buttons say what they will do ("Redo: Merged R0300 into R0226"). Undos and redos are logged as entries of their own, and the audit log shows where each change stands ("Undone by #5", "Redone by #6"); earlier entries are never changed. |
| **Rule profile** | A **Rules** tab to switch each rule on or off, change its severity (error/warning), choose required fields, set the plausible age range, adjust the "likely"/"possible" match thresholds and add the team's own nicknames (`raj = rajesh`). Changes are previewed first ("Issues: 236 → 225 · Duplicate groups: 45 → 45"), take effect only when applied, are logged setting by setting and can be undone. Profiles export and import as JSON so a team can share one set of rules; imported files are validated and rejected with reasons. |
| **Large files** | Files of **10,000+ rows** are analysed in a **Web Worker**, so the page stays responsive: a progress bar shows the current step (checking rules → scoring the imported file → comparing for duplicates), and the Audit log and Undo keep working. If the records change mid-run (an undo, a fix), the run is cancelled and restarted, so out-of-date results are never shown. Smaller files are analysed directly, as before. **Load large demo** on the import screen generates ~28,000 fictional records to try it. |
| **Audit & export** | Every import, fix, edit, merge, dismissal, rule-profile change, undo and redo is logged with before/after values. Merged values that rested on weak evidence say so in the audit source, e.g. `R0002 (most recently updated; low confidence: 1 of 2 records)`, so they can be found again later. Export the cleaned records and the audit log as CSV (formula-injection protected). |

### Screenshots

| Import | Issues needing a person |
|---|---|
| ![Import screen](docs/screenshots/01-import.png) | ![Issue list with suggested fixes and inline edit](docs/screenshots/03-issues.png) |

| Duplicate review and merge | Audit log |
|---|---|
| ![Merge editor comparing two records field by field](docs/screenshots/04-duplicates-merge.png) | ![Audit log with field-level changes](docs/screenshots/05-audit-log.png) |

| Export and session summary | Mobile |
|---|---|
| ![Export screen](docs/screenshots/06-export.png) | ![Overview on a phone](docs/screenshots/07-mobile-overview.png) |

| Undo in the audit log | Redo: header buttons and audit log |
|---|---|
| ![Audit log showing a merge marked "Undone by #4" and the undo entry that restored the record](docs/screenshots/08-audit-undo.png) | ![Header with Undo and Redo buttons; audit log with a merge marked "Redone by", the redo entry that removed the record again, and the undo before it](docs/screenshots/18-audit-redo.png) |

| Rule profile editor with live preview | Rule-profile change in the audit log |
|---|---|
| ![Rules tab: rules switched on/off, severities, thresholds and a preview of the effect before applying](docs/screenshots/09-rule-profile.png) | ![Audit entry listing each changed setting with its old and new value](docs/screenshots/10-audit-profile.png) |

| "Merge all likely" review list | Batch merge in the audit log |
|---|---|
| ![Review list of 40 likely groups, each with the values the merge would drop and a checkbox to leave it out](docs/screenshots/11-batch-merge-review.png) | ![One "Batch merge" audit entry for 40 groups with each field change tagged by its merge](docs/screenshots/12-batch-merge-audit.png) |

| Large file: analysis running in the background | Large file: results |
|---|---|
| ![Progress panel "Analysing 28,006 records…, Comparing records for duplicates, 21%" while the tabs stay usable](docs/screenshots/13-large-file-progress.png) | ![Overview of 28,006 records: 13,385 issues and 2,790 duplicate groups](docs/screenshots/14-large-file-overview.png) |

| Large upload: reading a 19 MB file in the background | Reading progress on a phone (390 px) |
|---|---|
| !["Reading large-115000.csv…" with a Cancel button, a 32 % progress bar and "6.0 of 18.4 MB · 41,986 rows so far"](docs/screenshots/16-reading-large-file.png) | <img src="docs/screenshots/17-mobile-reading.png" alt="The same reading panel at phone width, wrapping without sideways scrolling" width="300"> |

| Merge editor: the same name written two ways keeps the standard spelling |
|---|
| ![Merge editor for R0226 and R0300: First name "Noah" (older record) is kept over "NOAH" (newer record); the Rule column reads "all agree, kept the standard format"](docs/screenshots/19-merge-standard-format.png) |

| Merge editor: field-level confidence (three records, one with first and last name swapped) |
|---|
| ![Merge editor for R0081, R0301 and R0307: the summary reads "Merge confidence: low. Check these 3 fields before merging: Last name, Program, First name."; First name has a "medium confidence · 2 of 3" badge, Last name and Program "low confidence · 1 of 3", and both name rows say "First and last name look swapped in one of the records"](docs/screenshots/20-merge-confidence.png) |

| Merge all likely: a confidence per group, with hints for nicknames and swapped names |
|---|
| ![Batch review of 40 likely groups: "33 low confidence" in the toolbar, an "Untick low-confidence groups" button, a Confidence column (high/low) and values to check such as "First name: keeps Daniel (R0025, newest; 1 of 2 records), drops Dan — Dan and Daniel are forms of the same first name"](docs/screenshots/21-batch-confidence.png) |

| Issues tab on a phone (390 px): the table scrolls inside its box, the page does not |
|---|
| <img src="docs/screenshots/15-mobile-issues.png" alt="Issues tab at phone width with the filters fitting the screen and the issue table cut off at the panel edge" width="300"> |

Screenshots use the built-in demo dataset: ~450 **fictional** admissions inquiries generated from a fixed seed, with reserved `example.com` / `example.ca` emails and 555-01xx phone numbers.

## How the matching works (short version)

1. **Normalise** each record: lower-case letters-only names, canonical first name (nickname → formal), normalised email, phone, date and postal code.
2. **Block**: give each record keys such as `email`, `phone`, `soundex(last name) + date of birth`, `soundex(last name) + postal code`. Only records that share a key are compared, so 450 records need a few hundred comparisons instead of ~100,000. Very large blocks (a shared office phone) are skipped.
3. **Score** each candidate pair: name 35 %, email 30 %, phone 20 %, date of birth 15 %, postal code 5 %, counted only for fields both records have. A different email or phone counts half against (people have personal and work addresses). A conflicting date of birth or a clearly different first name caps the score at 60 % — same surname and household is a family, not a duplicate.
4. **Group** pairs that overlap (A≈B, B≈C) with union–find so a person sees one group, not three pairs.

Details, trade-offs and the data model are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start

Requirements: Node.js 20+.

```bash
git clone https://github.com/bharathgopalswamy/datasteward.git
cd datasteward
npm install
npm run dev        # http://localhost:5173 — click "Load demo dataset"
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit and component tests (Vitest + React Testing Library) |
| `npm run test:e2e` | Browser smoke tests (Playwright, Chromium) against the production build; run `npx playwright install chromium` once first |
| `npm run test:coverage` | Tests with coverage |
| `npm run lint` | oxlint |
| `npm run typecheck` | TypeScript strict mode |
| `npm run build` | Production build into `dist/` (static files, deployable to any static host) |

To try your own data, click **Download sample CSV** on the import screen to see the expected shape.

### Rule profile file format

```json
{
  "version": 1,
  "name": "Admissions NS",
  "rules": { "whitespace": { "enabled": false, "severity": "warning" }, "phone-format": { "enabled": true, "severity": "error" } },
  "requiredFields": ["firstName", "lastName", "email", "phone"],
  "minAge": 14,
  "maxAge": 100,
  "likelyThreshold": 0.85,
  "possibleThreshold": 0.75,
  "nicknames": { "raj": "rajesh" }
}
```

Any setting left out keeps its default, so a short hand-written file works. **Export profile** on the Rules tab writes the full file.

## Testing

250 unit/component tests and 14 browser smoke tests:

- **Domain logic (`src/core`, ~98 % statement coverage):** CSV parsing edge cases and injection protection, the streaming parser (text split at **every** position gives the same rows as parsing it whole, including quotes, doubled quotes and CRLF split across pieces), streamed import (any piece size, accented letters split between pieces, BOM, non-UTF-8 files rejected, progress only going up, the worker protocol), header mapping, every normalisation and validation rule (including ambiguous dates and postal/province mismatches), the quality score, Jaro–Winkler and Soundex, duplicate scoring (nicknames, swapped names, family members, conflicting birth dates), blocking, grouping, survivorship rules (including the standard-format rule: spellings of one value compared by meaning, the standard one kept, never preferred over a newer different value, and 300 generated merges where the kept value always comes from one of the records and doesn't depend on record order), field-level merge confidence (each level and its boundary: a 2–2 tie is low, invalid values make the only valid one medium, reviewed fields don't lower the merge, the swap/nickname/typo hints, and invariants checked on every demo duplicate group: a newest-wins value is never "high", full agreement always is), every reducer action and its audit entry, undo (fixes, merges, dismissals, multiple steps, the 50-step limit, history cleared on import), redo (fixes, merges, batch merges, rule profiles, several steps in order, undo again after a redo, cleared by a new change but not by a change that does nothing, cleared on import/reset, and 600 random edits/undos/redos checked against a simple history model, including the 50-step limit), rule profiles (disabled rules, severity overrides, required fields, age range, thresholds, team nicknames, JSON import validation and round-trip, setting-by-setting diff, apply/undo in the reducer, kept across imports), batch merge (which groups qualify, values to check, all-or-nothing, one undo step, audit summary and CSV, the whole demo dataset), CSV exports, the demo generator (deterministic, fictional-only values), the analysis used by the worker (same results as calling each step, progress only going up, results that survive a structured clone, errors posted instead of thrown) and record IDs past R9999 (ordered by number, so a merge keeps the first-imported record).
- **UI (`src/__tests__`):** import (valid file, unreadable file), safe fixes, inline edit of an issue, merging, the "kept the standard format" note in the merge editor, confidence badges, hints and the summary line (and how they change when the reviewer picks a value), the low-confidence note in the audit log, the batch review's confidence column and "Untick low-confidence groups", overriding a survivor value, dismissing a false match, undo from the button and with Ctrl+Z (and Ctrl+Z left alone while typing), redo from the button and with Ctrl+Shift+Z and Ctrl+Y (with "Redone by" in the audit log), redo forgotten after a new change, previewing/applying/undoing a rule change, invalid settings blocked, importing good and bad profile files, reviewing and confirming a batch merge (unticking groups, then undoing it), cancelling the review, the demo dataset and starting over; and, with a fake worker that runs the real analysis code, the large-file flow: progress panel, audit log usable mid-run, a run cancelled by Undo, and a rule change that can't be applied until its preview has finished; and, with a fake import worker, reading a large file: progress, Cancel (late answers ignored), answers to an older request ignored, file errors shown as on the main thread, fallback to the main thread with a notice when the worker fails, small files without a worker, files over 20 MB refused.
- **Worker hook (`src/__tests__/useAnalysis.test.tsx`):** small files stay on the main thread, large files go to the worker and give the same result, stale runs are terminated and their answers ignored, the worker is stopped on unmount, and a worker that fails falls back to the main thread.

- **Browser smoke tests (`e2e/`, Playwright):** run in real Chromium against the **production build** (`vite build` + `vite preview`), so they check the files a user actually gets. Demo workflow (load, safe fixes, undo and redo with the keyboard shortcut, batch merge with one group unticked and undo, CSV downloads), importing a file through the file picker (column mapping, ignored columns, formula-safe export, files that can't be imported), the large demo analysed by the **real** Web Worker (the unit tests use a fake one), a ~4 MB CSV uploaded through the file picker and read by the **real** import worker and then analysed (every row arrives as a record), a file over 20 MB refused, merge confidence on the demo data (a three-record group with a swapped name, a reviewer pick becoming "reviewed", unticking the low-confidence groups in the batch review), and a 390 px phone screen where no tab may scroll sideways. Any console error or uncaught exception fails the test.

GitHub Actions runs lint, type-check, tests with coverage and the build in one job, and the Playwright smoke tests in a second job, on every push and pull request. When the browser job fails, its report and traces are kept as a build artifact for 7 days.

## Tech stack

React 19 · TypeScript (strict) · Vite · Vitest · React Testing Library · Playwright · oxlint · GitHub Actions. No backend and no runtime dependencies besides React.

## Project structure

```text
src/
├── core/                 # Framework-free domain logic (all unit-tested)
│   ├── csv.ts            # RFC 4180 parse/write (streaming CsvParser), CSV-injection protection
│   ├── importCsv.ts      # File → records: UTF-8 stream decode, progress, notes; import-worker protocol
│   ├── mapping.ts        # Header → field auto-mapping
│   ├── normalize.ts      # Names, email, phone, postal code, province, dates
│   ├── profile.ts        # Rule profile: defaults, JSON parse/validate, diff
│   ├── rules.ts          # Validation rules and quality score
│   ├── quality.ts        # Dataset report for the dashboard
│   ├── similarity.ts     # Jaro–Winkler, Soundex, nicknames
│   ├── duplicates.ts     # Blocking, pair scoring, grouping
│   ├── merge.ts          # Survivorship rules
│   ├── batchMerge.ts     # Which likely groups can be merged in bulk; values to check
│   ├── confidence.ts     # Field-level merge confidence and swap/nickname/typo hints
│   ├── store.ts          # Reducer: every change + its audit entry; undo and redo
│   ├── exporters.ts      # Clean-records and audit CSV
│   ├── demoData.ts       # Seeded fictional dataset
│   └── analysis.ts       # analyze(): issues + report + duplicate groups, with progress; worker protocol
├── components/           # Import (+ ReadingStatus), Overview, Issues, Duplicates, Rules, Audit, Export, AnalysisStatus
├── import.worker.ts      # Web Worker entry: reads and parses files over 1 MB (core/importCsv.ts)
├── useCsvImport.ts       # Hook: main thread for small files, worker for 1 MB+, cancel, fallback
├── analysis.worker.ts    # Web Worker entry: runs core/analysis.ts off the main thread
├── useAnalysis.ts        # Hook: main thread for small files, worker for 10,000+ rows, cancels stale runs
├── App.tsx               # State (useReducer) and derived data (useAnalysis)
└── index.css
e2e/                      # Playwright smoke tests (production build, real browser)
docs/ARCHITECTURE.md · DEVLOG.md · docs/screenshots/
```

## Limitations

- Files are limited to 20 MB (about 130,000 rows of the sample format). Files over 1 MB are read in one Web Worker and files of 10,000+ rows analysed in another, so the page stays responsive, but the records are copied between the threads (structured clone): on a 19 MB file the longest pause was about 0.15 s, against about 0.5 s with everything on the main thread. Applying changes (fixes, merges) still runs on the main thread. A much larger CRM would run the same `src/core` logic server-side.
- Only UTF-8 files are accepted (Excel: "CSV UTF-8"). A file saved in an older Windows encoding is rejected with that hint rather than guessed.
- Blocks of more than 50 records sharing one matching key are skipped to keep matching fast (this matters more in large files); those records are still compared through their other keys (email, phone, birth date, postal code).
- The built-in nickname list and the 16 rules are a small, Canada-focused starting set. A team can switch rules off, change severities and add nicknames through a rule profile, but cannot write new kinds of rules.
- Rule profiles are not saved in the browser; export the JSON to keep one.
- Names typed in mixed case are left alone (so "MacDonald" is not turned into "Macdonald"); "mcdonald" becomes "Mcdonald".
- No direct CRM connection: it works on exported files and produces files to re-import.
- Data is kept in memory only; refreshing the page clears it.

## How this was built

Bharath Gopalsamy defined the problem from his admissions-office work with CRM data (duplicate inquiries, inconsistent formats), chose the rules and workflow, and reviews every change. The code was written with AI pair-programming (Claude), commit by commit, with [DEVLOG.md](DEVLOG.md) explaining each design decision so it can be maintained and explained. Commits made this way carry a `Co-Authored-By: Claude` line.

No real student, applicant or institutional data is used anywhere in this repository.

## Author

**Bharath Gopalsamy** — Master of Applied Computer Science, St. Francis Xavier University
[GitHub](https://github.com/bharathgopalswamy) · [LinkedIn](https://www.linkedin.com/in/bharathgopalsamy) · [Portfolio](https://bharathgopalsamy.vercel.app)
