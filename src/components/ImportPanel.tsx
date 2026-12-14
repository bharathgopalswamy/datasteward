import { useRef, useState } from 'react';
import { demoCsvHeaders, demoRows, generateDemoRecords, toCsv, type ContactRecord } from '../core';
import { downloadText } from '../download';
import { useCsvImport, type CsvImportOptions } from '../useCsvImport';
import { ReadingStatus } from './ReadingStatus';

interface Props {
  onImport: (fileName: string, records: ContactRecord[], notes: string[]) => void;
  /** When to read files in a Web Worker and how to create it (tests pass a fake worker). */
  importOptions?: CsvImportOptions;
}

export const MAX_MB = 20;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const LARGE_DEMO_PEOPLE = 25_000;

export function ImportPanel({ onImport, importOptions }: Props) {
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { reading, read, cancel } = useCsvImport(
    (fileName, result) => onImport(fileName, result.records, result.notes),
    setError,
    importOptions
  );

  const readFile = (file: File) => {
    setError('');
    if (file.size > MAX_BYTES) {
      setError(`The file is larger than ${MAX_MB} MB. Split it into smaller files.`);
      return;
    }
    read(file);
  };

  const loadDemo = () => onImport('demo-admissions-inquiries.csv', generateDemoRecords(), []);
  // Same generator, 25,000 people: large enough that the analysis runs in a background worker.
  const loadLargeDemo = () =>
    onImport('demo-large-admissions-inquiries.csv', generateDemoRecords({ people: LARGE_DEMO_PEOPLE }), []);

  const downloadSample = () => {
    const records = generateDemoRecords();
    downloadText(toCsv(demoCsvHeaders(), demoRows(records)), 'sample-admissions-inquiries.csv');
  };

  return (
    <section className="import">
      <div className="panel import-main">
        <h2>Import a contact or applicant export</h2>
        <p className="muted">
          Upload a CSV exported from a CRM, student information system or spreadsheet. Columns such as
          “First Name”, “Email Address”, “Mobile” or “Postal Code” are recognised automatically.
          The file is processed in your browser and is never uploaded to a server.
        </p>

        <label
          className="dropzone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files[0];
            if (file && !reading) readFile(file);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            disabled={!!reading}
            aria-label="Choose a CSV file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) readFile(file);
              e.target.value = '';
            }}
          />
          <strong>Drop a CSV file here</strong>
          <span>or click to choose one (max {MAX_MB} MB)</span>
        </label>

        {reading && <ReadingStatus status={reading} onCancel={cancel} />}

        {error && (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        )}

        <div className="import-actions">
          <button type="button" className="btn btn-primary" onClick={loadDemo} disabled={!!reading}>
            Load demo dataset
          </button>
          <button type="button" className="btn" onClick={downloadSample}>
            Download sample CSV
          </button>
          <button type="button" className="btn" onClick={loadLargeDemo} disabled={!!reading}>
            Load large demo (~28,000 records)
          </button>
        </div>
        <p className="small muted">
          The demo is fictional admissions-inquiry data: ~450 records with typical formatting errors and duplicates. The
          large demo uses the same generator at 25,000 people to show how files of 10,000+ rows are analysed in the
          background. Files over 1 MB are also read in the background, with progress and a Cancel button.
        </p>
      </div>

      <aside className="panel import-steps">
        <h3>What DataSteward does</h3>
        <ol>
          <li>
            <strong>Checks quality</strong>
            <span>Required fields, email, North American phone, Canadian postal code vs. province, ambiguous dates.</span>
          </li>
          <li>
            <strong>Fixes formatting safely</strong>
            <span>Only changes that cannot alter meaning are automatic. Everything else waits for a person.</span>
          </li>
          <li>
            <strong>Finds duplicates</strong>
            <span>Fuzzy name matching with nicknames, typos and swapped names, plus email, phone and birth date.</span>
          </li>
          <li>
            <strong>Merges with an audit trail</strong>
            <span>Every fix, merge and edit is logged and exportable with the cleaned file.</span>
          </li>
        </ol>
      </aside>
    </section>
  );
}
