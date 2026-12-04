import { act } from '@testing-library/react';
import { handleAnalysisRequest, type AnalysisMessage, type AnalysisRequest } from '../core';
import type { AnalysisWorker } from '../useAnalysis';

/**
 * Stands in for a Web Worker. It runs the same code the real worker runs
 * (handleAnalysisRequest), but only when the test says so, so the test can
 * look at the page while a run is "in progress".
 */
export class FakeWorker implements AnalysisWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: MessageEvent<AnalysisMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  request: AnalysisRequest | null = null;
  terminated = false;

  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(request: AnalysisRequest) {
    this.request = request;
  }
  terminate() {
    this.terminated = true;
  }
  /** Runs the request; `upTo` stops after that many messages. */
  finish(upTo = Infinity) {
    const messages: AnalysisMessage[] = [];
    handleAnalysisRequest(this.request!, (m) => messages.push(m));
    act(() => {
      for (const data of messages.slice(0, upTo)) {
        // A terminated worker never delivers anything.
        if (!this.terminated) this.onmessage?.({ data } as MessageEvent<AnalysisMessage>);
      }
    });
  }
  /** Sends a message the test makes up (e.g. one with an old id). */
  send(data: AnalysisMessage) {
    act(() => this.onmessage?.({ data } as MessageEvent<AnalysisMessage>));
  }
  fail(message: string) {
    act(() => this.onerror?.({ message, preventDefault() {} } as ErrorEvent));
  }
}

