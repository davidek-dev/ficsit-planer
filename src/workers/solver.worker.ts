/// <reference lib="webworker" />
/**
 * Löst Pläne im Hintergrund, damit die Oberfläche flüssig bleibt.
 * HiGHS (WASM) wird erst geladen, wenn der Planer zum ersten Mal rechnet.
 */
import loadHighs from 'highs';
import wasmUrl from 'highs/runtime?url';
import { solvePlan, type LpSolver, type PlanInput } from '../calc/planner';

let highs: ReturnType<typeof loadHighs> | null = null;

const solve: LpSolver = async (lp) => {
  highs ??= loadHighs({ locateFile: () => wasmUrl });
  const h = await highs;
  const res = h.solve(lp, { output_flag: false });
  const values: Record<string, number> = {};
  for (const [name, col] of Object.entries(res.Columns ?? {})) values[name] = (col as { Primal: number }).Primal;
  return { status: res.Status, objective: res.ObjectiveValue, values };
};

self.onmessage = async (e: MessageEvent<{ id: number; inputs: PlanInput[] }>) => {
  const { id, inputs } = e.data;
  try {
    const results = [];
    for (const input of inputs) results.push(await solvePlan(input, solve));
    self.postMessage({ id, results });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
