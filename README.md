# DataSteward — CRM data-quality workbench

[![CI](https://github.com/bharathgopalswamy/datasteward/actions/workflows/ci.yml/badge.svg)](https://github.com/bharathgopalswamy/datasteward/actions/workflows/ci.yml)

DataSteward checks, cleans and de-duplicates contact and applicant exports from a CRM or student information system — the kind of file an admissions, advancement or sales-operations team exports every week. It runs entirely in the browser: the file is never uploaded anywhere.

It was built around a real problem in admissions work: the same prospective student enters the CRM several times (web form, campus tour, education fair, phone call), each time slightly differently — "Bob" vs "Robert", a typo in the surname, a work email instead of a personal one, a phone number typed without punctuation, "Nova Scotia" instead of "NS". Those records split communication history, inflate funnel reports and send duplicate emails.

![Quality overview of the demo dataset](docs/screenshots/02-overview.png)

## What it does

| Step | Feature |
|---|---|
| **Import** | CSV upload or drag-and-drop (RFC 4180, quoted commas/line breaks, Excel BOM). Columns are mapped automatically from common CRM header names ("Email Address", "Mobile", "Birthdate", "Lead Source", …); unrecognised columns are listed. |
| **Validate** | 16 rules: required fields, email, North American phone numbers, Canadian postal codes (including letters Canada Post never uses), postal code region vs. province, province names and aliases, dates of birth (future, implausible, **ambiguous day/month order**), name capitalisation, stray spaces. |
| **Score** | Each record gets a quality score (100 − 25 per error − 5 per warning); the dashboard shows the average, clean records, records with errors, issues by rule and field completeness. |
| **Fix safely** | One click applies only formatting fixes that cannot change meaning (e.g. `9025550123` → `(902) 555-0123`, `b2g2w5` → `B2G 2W5`, `Nova Scotia` → `NS`). Anything that needs judgement — an invalid email, `03/04/2001`, a postal code from another province — is left for a person and can be edited inline. |
| **Find duplicates** | Fuzzy matching with Jaro–Winkler name similarity, nicknames (Bob → Robert), swapped first/last names, email, phone, date of birth and postal code. Blocking keeps it fast; overlapping matches are grouped with union–find. Results are "likely" (≥ 90 %) or "possible" (75–89 %), each with the reasons. |
| **Merge** | Side-by-side merge editor with proposed survivor values (agreed value → only valid value → most recently updated) that the reviewer can override field by field, or "Not the same person". |
| **Undo** | **Undo** in the header (or Ctrl+Z / ⌘Z outside text fields) reverses the last fix, edit, merge or "not the same person" decision — up to 50 steps. A merged record comes back with its original values. The undo is itself logged; earlier audit entries are never changed. |
| **Audit & export** | Every import, fix, edit, merge, dismissal and undo is logged with before/after values. Export the cleaned records and the audit log as CSV (formula-injection protected). |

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

| Undo in the audit log |
|---|
| ![Audit log showing a merge marked "Undone by #4" and the undo entry that restored the record](docs/screenshots/08-audit-undo.png) |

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
| `npm test` | All tests (Vitest + React Testing Library) |
| `npm run test:coverage` | Tests with coverage |
| `npm run lint` | oxlint |
| `npm run typecheck` | TypeScript strict mode |
| `npm run build` | Production build into `dist/` (static files, deployable to any static host) |

To try your own data, click **Download sample CSV** on the import screen to see the expected shape.

## Testing

89 tests:

- **Domain logic (`src/core`, ~98 % statement coverage):** CSV parsing edge cases and injection protection, header mapping, every normalisation and validation rule (including ambiguous dates and postal/province mismatches), the quality score, Jaro–Winkler and Soundex, duplicate scoring (nicknames, swapped names, family members, conflicting birth dates), blocking, grouping, survivorship rules, every reducer action and its audit entry, undo (fixes, merges, dismissals, multiple steps, the 50-step limit, history cleared on import), CSV exports, and the demo generator (deterministic, fictional-only values).
- **UI (`src/__tests__`):** import (valid file, unreadable file), safe fixes, inline edit of an issue, merging, overriding a survivor value, dismissing a false match, undo from the button and with Ctrl+Z (and Ctrl+Z left alone while typing), the demo dataset and starting over.

GitHub Actions runs lint, type-check, tests with coverage and the build on every push and pull request.

## Tech stack

React 19 · TypeScript (strict) · Vite · Vitest · React Testing Library · oxlint · GitHub Actions. No backend and no runtime dependencies besides React.

## Project structure

```text
src/
├── core/                 # Framework-free domain logic (all unit-tested)
│   ├── csv.ts            # RFC 4180 parse/write, CSV-injection protection
│   ├── mapping.ts        # Header → field auto-mapping
│   ├── normalize.ts      # Names, email, phone, postal code, province, dates
│   ├── rules.ts          # Validation rules and quality score
│   ├── quality.ts        # Dataset report for the dashboard
│   ├── similarity.ts     # Jaro–Winkler, Soundex, nicknames
│   ├── duplicates.ts     # Blocking, pair scoring, grouping
│   ├── merge.ts          # Survivorship rules
│   ├── store.ts          # Reducer: every change + its audit entry; undo stack
│   ├── exporters.ts      # Clean-records and audit CSV
│   └── demoData.ts       # Seeded fictional dataset
├── components/           # Import, Overview, Issues, Duplicates, Audit, Export
├── App.tsx               # State (useReducer) and derived data (useMemo)
└── index.css
docs/ARCHITECTURE.md · DEVLOG.md · docs/screenshots/
```

## Limitations

- Designed for files up to a few thousand rows in the browser; a larger CRM would run the same logic server-side or in a Web Worker.
- Nickname list and validation rules are a small, Canada-focused starting set; a real deployment would configure them per organisation.
- Names typed in mixed case are left alone (so "MacDonald" is not turned into "Macdonald"); "mcdonald" becomes "Mcdonald".
- No direct CRM connection: it works on exported files and produces files to re-import.
- Data is kept in memory only; refreshing the page clears it.
- Undo has no redo; an undone change can be made again by hand.

## How this was built

Bharath Gopalsamy defined the problem from his admissions-office work with CRM data (duplicate inquiries, inconsistent formats), chose the rules and workflow, and reviews every change. The code was written with AI pair-programming (Claude), commit by commit, with [DEVLOG.md](DEVLOG.md) explaining each design decision so it can be maintained and explained. Commits made this way carry a `Co-Authored-By: Claude` line.

No real student, applicant or institutional data is used anywhere in this repository.

## Author

**Bharath Gopalsamy** — Master of Applied Computer Science, St. Francis Xavier University
[GitHub](https://github.com/bharathgopalswamy) · [LinkedIn](https://www.linkedin.com/in/bharathgopalsamy) · [Portfolio](https://bharathgopalsamy.vercel.app)
