/**
 * Schnittstelle zum Solver-Worker. Mehrere Pläne können in einem Aufruf gelöst werden
 * (z. B. für den Vergleich mit gesperrten Alternativrezepten).
 */
import type { PlanFailure, PlanInput, PlanResult } from '../calc/planner';

type Result = PlanResult | PlanFailure;
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (r: Result[]) => void; reject: (e: Error) => void }>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('../workers/solver.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; results?: Result[]; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error));
      else p.resolve(e.data.results!);
    };
  }
  return worker;
}

export function solveMany(inputs: PlanInput[]): Promise<Result[]> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, inputs });
  });
}
