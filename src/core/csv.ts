// RFC 4180 CSV parsing and writing with no dependencies.

/** Parses CSV text into rows of cells. Handles quotes, escaped quotes ("") and CRLF/LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const input = text.replace(/^﻿/, ''); // strip Excel's byte-order mark

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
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
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (inQuotes) {
    throw new Error('The file has an unclosed quote, so it cannot be read reliably.');
  }

  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Ignore completely blank lines (common at the end of exported files).
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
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
