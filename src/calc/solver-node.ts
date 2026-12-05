/**
 * HiGHS-Anbindung für Node (Tests und Skripte). Im Browser läuft der Solver
 * stattdessen in src/workers/solver.worker.ts.
 */
import loadHighs from 'highs';
import type { LpSolver } from './planner';

let highsPromise: ReturnType<typeof loadHighs> | null = null;

export const solveNode: LpSolver = async (lp) => {
  highsPromise ??= loadHighs();
  const highs = await highsPromise;
  const res = highs.solve(lp, { output_flag: false });
  const values: Record<string, number> = {};
  for (const [name, col] of Object.entries(res.Columns ?? {})) values[name] = (col as { Primal: number }).Primal;
  return { status: res.Status, objective: res.ObjectiveValue, values };
};
