import { describe, expect, it } from 'vitest';
import { parseCsv } from '../csv';
import { demoCsvHeaders, demoRows, generateDemoRecords } from '../demoData';
import { toCsv } from '../csv';
import {
  blobStream,
  bytesStream,
  handleImportRequest,
  importCsvFile,
  importCsvStream,
  recordsFromRows,
  type ImportMessage,
  type ImportProgress,
} from '../importCsv';
import { rowsToRecords } from '../mapping';

const encode = (text: string) => new TextEncoder().encode(text);
const SAMPLE = 'First Name,Last Name,Email Address,Notes\r\nAva,Smith,ava@example.ca,x\r\nRené,Côté,rene@example.ca,\r\n';

async function importText(text: string, pieceSize = 7, onProgress?: (p: ImportProgress) => void) {
  const bytes = encode(text);
  return importCsvStream(bytesStream(bytes, pieceSize), bytes.length, onProgress);
}

describe('recordsFromRows', () => {
  it('maps rows to records and notes the columns it ignored', () => {
    const result = recordsFromRows(parseCsv(SAMPLE));
    expect(result.records.map((r) => r.firstName)).toEqual(['Ava', 'René']);
    expect(result.notes).toEqual(['Ignored columns: Notes']);
  });

  it('explains a file with headers only, or with no name or email column', () => {
    expect(() => recordsFromRows([['First Name', 'Email']])).toThrow('The file has headers but no data rows.');
    expect(() => recordsFromRows([['colour', 'size'], ['red', '10']])).toThrow(/No name or email column/);
    expect(() => recordsFromRows([])).toThrow('The file is empty.');
  });
});

describe('importCsvStream', () => {
  it('gives the same records as parsing the whole text at once, for any piece size', async () => {
    const expected = rowsToRecords(parseCsv(SAMPLE)).records;
    for (const size of [1, 2, 3, 5, 64, 100_000]) {
      expect((await importText(SAMPLE, size)).records, `pieces of ${size} bytes`).toEqual(expected);
    }
  });

  it('decodes accented letters split between pieces (é is two bytes in UTF-8)', async () => {
    // With 1-byte pieces every multi-byte character is split.
    const result = await importText(SAMPLE, 1);
    expect(result.records[1]).toMatchObject({ firstName: 'René', lastName: 'Côté' });
  });

  it("drops Excel's byte-order mark so the first header is still recognised", async () => {
    const result = await importText('﻿First Name,Email\nAva,ava@example.ca\n', 2);
    expect(result.records[0]).toMatchObject({ firstName: 'Ava', email: 'ava@example.ca' });
    expect(result.notes).toEqual([]);
  });

  it('rejects a file that is not UTF-8 instead of showing garbled names', async () => {
    // "René" saved as Windows-1252: é is the single byte 0xE9, which is invalid UTF-8 here.
    const bytes = new Uint8Array([...encode('First Name\nRen'), 0xe9, ...encode('\n')]);
    await expect(importCsvStream(bytesStream(bytes, 4), bytes.length)).rejects.toThrow(/not UTF-8 text.*CSV UTF-8/);
  });

  it('reports progress that only goes up and ends at 100', async () => {
    const records = generateDemoRecords({ people: 300 });
    const text = toCsv(demoCsvHeaders(), demoRows(records));
    const seen: ImportProgress[] = [];
    const result = await importText(text, 4096, (p) => seen.push(p));

    expect(result.records).toHaveLength(records.length);
    expect(seen.length).toBeGreaterThan(5);
    const percents = seen.map((p) => p.percent);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
    expect(new Set(percents).size).toBe(percents.length); // no repeats
    expect(seen.at(-1)).toMatchObject({ percent: 100, bytesRead: encode(text).length, rows: records.length + 1 });
    expect(seen.slice(0, -1).every((p) => p.percent < 100)).toBe(true);
  });

  it('passes on parse errors unchanged', async () => {
    await expect(importText('First Name\n"Ava')).rejects.toThrow(/unclosed quote/);
  });
});

describe('importCsvFile / blobStream', () => {
  it('reads a File in pieces when the File has no stream() (as in jsdom)', async () => {
    const file = new File([SAMPLE], 'x.csv');
    const reader = (await blobStream(file, 10)).getReader();
    const first = await reader.read();
    expect(first.value?.byteLength).toBe(10);
    reader.releaseLock();

    const result = await importCsvFile(new File([SAMPLE], 'x.csv'));
    expect(result.records).toHaveLength(2);
  });

  it('uses Blob.stream() where it exists', async () => {
    const blob = { size: 3, stream: () => bytesStream(encode('a\n1'), 1) } as unknown as Blob;
    await expect(importCsvFile(blob)).rejects.toThrow(/No name or email column/);
  });
});

describe('handleImportRequest (what the worker does)', () => {
  it('posts progress tagged with the request id, then the result', async () => {
    const messages: ImportMessage[] = [];
    await handleImportRequest({ id: 7, file: new File([SAMPLE], 'x.csv') }, (m) => messages.push(m));
    expect(messages.every((m) => m.id === 7)).toBe(true);
    expect(messages.at(-1)).toMatchObject({ type: 'result', result: { notes: ['Ignored columns: Notes'] } });
    expect(messages.slice(0, -1).every((m) => m.type === 'progress')).toBe(true);
  });

  it('posts an error message instead of throwing', async () => {
    const messages: ImportMessage[] = [];
    await handleImportRequest({ id: 8, file: new File(['colour\nred'], 'x.csv') }, (m) => messages.push(m));
    expect(messages.at(-1)).toEqual({ id: 8, type: 'error', message: expect.stringMatching(/No name or email column/) });
  });
});
