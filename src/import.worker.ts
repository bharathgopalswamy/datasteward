// Reads and parses large CSV files off the main thread, so the page keeps
// responding (and shows progress) while a big CRM export is read. The logic
// lives in core/importCsv.ts and is the same code the main thread runs for
// small files.
import { handleImportRequest, type ImportMessage, type ImportRequest } from './core/importCsv';

const post = (message: ImportMessage) => self.postMessage(message);

self.onmessage = (event: MessageEvent<ImportRequest>) => void handleImportRequest(event.data, post);
