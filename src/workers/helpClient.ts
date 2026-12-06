// Starts one Help pass in a Web Worker. The returned function cancels it (the worker is stopped),
// which is how stale results are dropped when the board changes meanwhile.
import type { HelpResult } from '../engine/helpCells';
import type { HelpRequest } from './help.worker';

export function runHelp(req: HelpRequest, done: (r: HelpResult) => void): () => void {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./help.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    done({ status: 'ok', ok: [], bad: [], unknown: [] });
    return () => undefined;
  }
  const w = worker;
  w.onmessage = (e: MessageEvent<HelpResult>) => {
    w.terminate();
    done(e.data);
  };
  w.onerror = () => {
    w.terminate();
    done({ status: 'ok', ok: [], bad: [], unknown: [] });
  };
  w.postMessage(req);
  return () => {
    w.onmessage = null;
    w.onerror = null;
    w.terminate();
  };
}
