import { act } from '@testing-library/react';
import { handleImportRequest, type ImportMessage, type ImportRequest } from '../core';
import type { ImportWorker } from '../useCsvImport';

/**
 * Stands in for the import Web Worker. It runs the same code the real worker
 * runs (handleImportRequest), but only when the test says so, so the test can
 * look at the page while a file is "being read".
 */
export class FakeImportWorker implements ImportWorker {
  static all: FakeImportWorker[] = [];
  onmessage: ((event: MessageEvent<ImportMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  request: ImportRequest | null = null;
  terminated = false;

  constructor() {
    FakeImportWorker.all.push(this);
  }
  postMessage(request: ImportRequest) {
    this.request = request;
  }
  terminate() {
    this.terminated = true;
  }
  /** Runs the request and delivers its messages; `upTo` stops after that many. */
  async finish(upTo = Infinity) {
    const messages: ImportMessage[] = [];
    await handleImportRequest(this.request!, (m) => messages.push(m));
    await act(async () => {
      for (const data of messages.slice(0, upTo)) {
        // A terminated worker never delivers anything.
        if (!this.terminated) this.onmessage?.({ data } as MessageEvent<ImportMessage>);
      }
    });
  }
  /** Sends a message the test makes up (e.g. one with an old id). */
  send(data: ImportMessage) {
    act(() => this.onmessage?.({ data } as MessageEvent<ImportMessage>));
  }
  fail(message: string) {
    act(() => this.onerror?.({ message, preventDefault() {} } as ErrorEvent));
  }
}
