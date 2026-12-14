import { CsvParser, isDataRow } from './csv';
import { rowsToRecords } from './mapping';
import type { ContactRecord } from './types';

/**
 * Turning a CSV file into contact records. The same functions run on the main
 * thread for small files and in a Web Worker (import.worker.ts) for large
 * ones, so both paths give exactly the same records, notes and errors.
 * Everything here is plain data, so it can be posted between threads.
 */

export interface CsvImport {
  records: ContactRecord[];
  /** Messages for the person, e.g. which columns were ignored. */
  notes: string[];
}

export interface ImportProgress {
  /** 0–100. Never goes down during one import. */
  percent: number;
  bytesRead: number;
  totalBytes: number;
  /** Complete rows read so far, header and blank lines included. */
  rows: number;
}

/** Maps parsed rows (first row = headers) to records and explains what was ignored. Throws a readable error. */
export function recordsFromRows(rows: string[][]): CsvImport {
  const result = rowsToRecords(rows.filter(isDataRow));
  if (result.records.length === 0) throw new Error('The file has headers but no data rows.');
  const notes: string[] = [];
  if (result.unmappedHeaders.length) notes.push(`Ignored columns: ${result.unmappedHeaders.join(', ')}`);
  return { records: result.records, notes };
}

/**
 * Reads a CSV file as a stream of bytes: it is decoded as UTF-8 and parsed
 * piece by piece, so progress can be reported while a large file is read.
 * Multi-byte characters split between pieces are handled by the decoder.
 */
export async function importCsvStream(
  stream: ReadableStream<Uint8Array>,
  totalBytes: number,
  onProgress?: (progress: ImportProgress) => void
): Promise<CsvImport> {
  const parser = new CsvParser();
  // fatal: a file that is not valid UTF-8 (e.g. saved as Windows-1252 with
  // accented names) is rejected instead of silently getting "�" characters.
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const rows: string[][] = [];
  const reader = stream.getReader();
  let bytesRead = 0;
  let lastPercent = -1;

  const report = (percent: number) => {
    if (percent <= lastPercent) return;
    lastPercent = percent;
    onProgress?.({ percent, bytesRead, totalBytes, rows: parser.rowCount });
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      for (const row of parser.push(decodeChunk(decoder, value, true))) rows.push(row);
      // Reading is most of the work; 100 is kept for when the records are built.
      report(totalBytes > 0 ? Math.min(99, Math.floor((bytesRead / totalBytes) * 99)) : 0);
    }
    for (const row of parser.push(decodeChunk(decoder, undefined, false))) rows.push(row);
    for (const row of parser.finish()) rows.push(row);
  } finally {
    reader.releaseLock();
  }

  const result = recordsFromRows(rows);
  report(100);
  return result;
}

function decodeChunk(decoder: TextDecoder, bytes: Uint8Array | undefined, stream: boolean): string {
  try {
    return decoder.decode(bytes, { stream });
  } catch {
    throw new Error('The file is not UTF-8 text. In Excel, save it as "CSV UTF-8 (Comma delimited)" and try again.');
  }
}

/** Imports a File (or any Blob): the path used on the main thread for small files and in the worker for large ones. */
export async function importCsvFile(file: Blob, onProgress?: (progress: ImportProgress) => void): Promise<CsvImport> {
  return importCsvStream(await blobStream(file), file.size, onProgress);
}

/**
 * The bytes of a Blob as a stream. Browsers and Node have Blob.stream(); the
 * jsdom File used in unit tests does not, so it is read whole and handed out
 * in 64 KB pieces, which also exercises the piece-by-piece parsing.
 */
export async function blobStream(blob: Blob, pieceSize = 64 * 1024): Promise<ReadableStream<Uint8Array>> {
  if (typeof blob.stream === 'function') return blob.stream();
  return bytesStream(new Uint8Array(await blob.arrayBuffer()), pieceSize);
}

/** A stream that hands out `bytes` in pieces of `pieceSize`. */
export function bytesStream(bytes: Uint8Array, pieceSize: number): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.subarray(offset, offset + pieceSize));
      offset += pieceSize;
    },
  });
}

/* ---------- Worker protocol ---------- */

export interface ImportRequest {
  /** Increases with every request, so an answer to an older request can be recognised and ignored. */
  id: number;
  /** The File the person chose. Posting a File to a worker shares it; its bytes are not copied. */
  file: Blob;
}

export type ImportMessage =
  | { id: number; type: 'progress'; progress: ImportProgress }
  | { id: number; type: 'result'; result: CsvImport }
  | { id: number; type: 'error'; message: string };

/**
 * What the import worker does with one request. Kept here (not in the worker
 * file) so tests can run exactly the same code without a real worker.
 */
export async function handleImportRequest(request: ImportRequest, post: (message: ImportMessage) => void): Promise<void> {
  const { id, file } = request;
  try {
    const result = await importCsvFile(file, (progress) => post({ id, type: 'progress', progress }));
    post({ id, type: 'result', result });
  } catch (e) {
    post({ id, type: 'error', message: e instanceof Error ? e.message : 'The file could not be read.' });
  }
}
