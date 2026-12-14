import { useCallback, useEffect, useRef, useState } from 'react';
import { importCsvFile, type CsvImport, type ImportMessage, type ImportProgress, type ImportRequest } from './core';

/**
 * Files of at least this many bytes are read and parsed in a Web Worker.
 * About 7,000 rows of a typical contact export. Below it, reading takes a few
 * milliseconds and a worker would only add start-up time.
 */
export const IMPORT_WORKER_BYTES = 1024 * 1024;

/** The parts of a Worker this hook uses, so tests can pass a fake one. */
export interface ImportWorker {
  postMessage(request: ImportRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<ImportMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export interface CsvImportOptions {
  /** File size in bytes from which the worker is used. */
  threshold?: number;
  /** Creates a worker. Undefined where workers don't exist (jsdom): files are then read on the main thread. */
  createWorker?: () => ImportWorker;
}

export interface ReadingStatus {
  fileName: string;
  /** Null until the first piece of the file has been read. */
  progress: ImportProgress | null;
  offMainThread: boolean;
}

const defaultCreateWorker: (() => ImportWorker) | undefined =
  typeof Worker === 'undefined'
    ? undefined
    : () => new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' }) as ImportWorker;

let nextRequestId = 1;

/**
 * Reads a CSV file into records. Large files are read in a Web Worker so the
 * page keeps responding and can show progress; the person can cancel, which
 * terminates the worker. If the worker cannot start, the file is read on the
 * main thread instead and a note says so. Errors in the file itself (no name
 * column, unclosed quote, not UTF-8) are reported the same way on both paths.
 */
export function useCsvImport(
  onDone: (fileName: string, result: CsvImport) => void,
  onError: (message: string) => void,
  options: CsvImportOptions = {}
) {
  const { threshold = IMPORT_WORKER_BYTES, createWorker = defaultCreateWorker } = options;
  const [reading, setReading] = useState<ReadingStatus | null>(null);
  const current = useRef<{ id: number; worker?: ImportWorker } | null>(null);
  // Latest callbacks, so a run that finishes later calls the current ones.
  const callbacks = useRef({ onDone, onError });
  useEffect(() => {
    callbacks.current = { onDone, onError };
  });

  const stop = useCallback(() => {
    current.current?.worker?.terminate();
    current.current = null;
  }, []);

  useEffect(() => stop, [stop]); // unmount: stop any run

  const readOnMainThread = useCallback((id: number, file: File, extraNotes: string[]) => {
    const isCurrent = () => current.current?.id === id;
    importCsvFile(file, (progress) => {
      if (isCurrent()) setReading((r) => (r ? { ...r, progress } : r));
    })
      .then((result) => {
        if (!isCurrent()) return;
        current.current = null;
        setReading(null);
        callbacks.current.onDone(file.name, { ...result, notes: [...result.notes, ...extraNotes] });
      })
      .catch((e: unknown) => {
        if (!isCurrent()) return;
        current.current = null;
        setReading(null);
        callbacks.current.onError(e instanceof Error ? e.message : 'The file could not be read.');
      });
  }, []);

  const read = useCallback(
    (file: File) => {
      stop();
      const id = nextRequestId++;
      const inWorker = !!createWorker && file.size >= threshold;
      setReading({ fileName: file.name, progress: null, offMainThread: inWorker });

      if (!inWorker || !createWorker) {
        current.current = { id };
        readOnMainThread(id, file, []);
        return;
      }

      const worker = createWorker();
      current.current = { id, worker };
      const finish = () => {
        worker.terminate();
        current.current = null;
        setReading(null);
      };
      worker.onmessage = ({ data: message }) => {
        if (message.id !== id || current.current?.id !== id) return; // an answer to an older request
        if (message.type === 'progress') {
          setReading((r) => (r ? { ...r, progress: message.progress } : r));
        } else if (message.type === 'result') {
          finish();
          callbacks.current.onDone(file.name, message.result);
        } else {
          finish();
          callbacks.current.onError(message.message);
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        if (current.current?.id !== id) return;
        worker.terminate();
        // The worker itself failed (not the file): read it here instead.
        current.current = { id };
        setReading((r) => (r ? { ...r, offMainThread: false } : r));
        const reason = event.message || 'the background worker could not be started';
        readOnMainThread(id, file, [
          `Background reading is not available (${reason}), so the file was read on the page itself. The records are the same.`,
        ]);
      };
      worker.postMessage({ id, file });
    },
    [createWorker, threshold, stop, readOnMainThread]
  );

  const cancel = useCallback(() => {
    stop();
    setReading(null);
  }, [stop]);

  return { reading, read, cancel };
}
