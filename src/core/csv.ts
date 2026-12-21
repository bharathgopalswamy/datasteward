// RFC 4180 CSV parsing and writing with no dependencies.

/**
 * RFC 4180 parser that accepts the text in pieces, so a large file can be read
 * as a stream: rows are returned as soon as they are complete, and a quote,
 * an escaped quote ("") or a CRLF that is split between two pieces is still
 * read correctly. `parseCsv` uses the same class for a whole string, so there
 * is only one implementation of the format.
 */
export class CsvParser {
  private row: string[] = [];
  private cell = '';
  private inQuotes = false;
  /** The previous piece ended on a quote inside a quoted cell: it is either `""` or the closing quote. */
  private quotePending = false;
  /** The previous piece ended on CR: a LF at the start of the next piece belongs to it. */
  private skipLf = false;
  private started = false;
  private done = false;
  /** Complete rows returned so far, blank lines included. */
  rowCount = 0;

  /** Adds the next piece of text and returns the rows it completed. */
  push(text: string): string[][] {
    if (this.done) throw new Error('CsvParser: push() after finish().');
    let input = text;
    if (!this.started && input.length > 0) {
      input = input.replace(/^\uFEFF/, ''); // strip Excel's byte-order mark
      this.started = true;
    }
    const rows: string[][] = [];
    let i = 0;

    if (this.skipLf && input.length > 0) {
      this.skipLf = false;
      if (input[0] === '\n') i = 1;
    }
    if (this.quotePending && input.length > 0) {
      this.quotePending = false;
      if (input[i] === '"') {
        this.cell += '"';
        i++;
      } else {
        this.inQuotes = false;
      }
    }

    // The loop works on local copies of the state (noticeably faster than
    // reading and writing fields for every character) and stores them back after.
    let row = this.row;
    let cell = this.cell;
    let inQuotes = this.inQuotes;
    const n = input.length;

    for (; i < n; i++) {
      const ch = input[i];

      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 === n) {
            this.quotePending = true; // decided by the next piece
          } else if (input[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r') {
          if (i + 1 === n) this.skipLf = true;
          else if (input[i + 1] === '\n') i++;
        }
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }

    this.row = row;
    this.cell = cell;
    this.inQuotes = inQuotes;
    this.rowCount += rows.length;
    return rows;
  }

  /** Ends the input and returns the last row, if the file does not end with a line break. */
  finish(): string[][] {
    this.done = true;
    if (this.quotePending) {
      this.quotePending = false;
      this.inQuotes = false; // a quote at the very end closes the cell
    }
    if (this.inQuotes) {
      throw new Error('The file has an unclosed quote, so it cannot be read reliably.');
    }
    if (this.cell !== '' || this.row.length > 0) {
      this.row.push(this.cell);
      const last = this.row;
      this.row = [];
      this.cell = '';
      this.rowCount++;
      return [last];
    }
    return [];
  }
}

/** True for a row with at least one non-blank cell. Blank lines are common at the end of exported files. */
export const isDataRow = (row: string[]) => row.some((c) => c.trim() !== '');

/** Parses CSV text into rows of cells. Handles quotes, escaped quotes ("") and CRLF/LF. Blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  const parser = new CsvParser();
  return [...parser.push(text), ...parser.finish()].filter(isDataRow);
}

// A spreadsheet runs a cell as a formula when it starts with one of these
// ("CSV injection"). Data typed by users must never be executed.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function toCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(toCsvCell).join(',')).join('\r\n') + '\r\n';
}
