// Runs the validation and duplicate detection for large files off the main
// thread, so the page keeps responding (scrolling, tabs, Undo) while it works.
// The logic itself lives in core/analysis.ts and is the same code the main
// thread runs for small files.
import { handleAnalysisRequest, type AnalysisMessage, type AnalysisRequest } from './core/analysis';

const post = (message: AnalysisMessage) => self.postMessage(message);

self.onmessage = (event: MessageEvent<AnalysisRequest>) => handleAnalysisRequest(event.data, post);
