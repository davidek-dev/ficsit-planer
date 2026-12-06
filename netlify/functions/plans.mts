/**
 * /api/plans       GET  Liste aller Pläne (Metadaten)
 * /api/plans/:id   GET  Plan lesen (mit ETag)
 * /api/plans/:id   PUT  Plan anlegen oder ändern (Gruppenpasswort).
 *                       Mit If-Match nur speichern, wenn niemand zwischendurch geändert hat (sonst 409).
 * /api/plans/:id   DELETE Plan löschen (Gruppenpasswort), samt seinen Aufgaben auf dem Board
 */
import type { Config, Context } from '@netlify/functions';
import { isSavedPlan, planMeta, type PlanMeta, type SavedPlan } from '../../src/shared/plan';
import { EMPTY_BOARD, type Board } from '../../src/shared/board';
import { authorOf, fail, handle, json, readJsonBody, requirePassword, store, updateJson, ifVersionOf, versionHeaders } from '../lib/http';

const INDEX = 'index';

export default handle(async (req: Request, context: Context) => {
  const s = store('plans');
  const id = context.params.id;

  if (req.method === 'GET' && !id) {
    return json(((await s.get(INDEX, { type: 'json' })) as PlanMeta[] | null) ?? []);
  }
  if (!id || !/^[a-z0-9-]{4,64}$/.test(id)) return fail(400, 'Ungültige Plan-ID.');

  if (req.method === 'GET') {
    const res = await s.getWithMetadata(`plan/${id}`, { type: 'text' });
    if (!res) return fail(404, 'Diesen Plan gibt es nicht (mehr).');
    return new Response(res.data, { headers: { 'content-type': 'application/json; charset=utf-8', ...versionHeaders(res.etag), 'cache-control': 'no-cache' } });
  }

  const denied = await requirePassword(req);
  if (denied) return denied;

  if (req.method === 'DELETE') {
    await s.delete(`plan/${id}`);
    await updateJson<PlanMeta[]>(s, INDEX, [], (cur) => cur.filter((m) => m.id !== id));
    // Aufgaben des Plans (Epic) auf dem Board mitlöschen
    await updateJson<Board>(store('board'), 'board', EMPTY_BOARD, (b) => ({ cards: (b.cards ?? []).filter((c) => c.planId !== id) }));
    return json({ ok: true });
  }

  if (req.method === 'PUT') {
    let body: unknown;
    try {
      body = await readJsonBody(req, 2 * 1024 * 1024);
    } catch {
      return fail(400, 'Der Plan konnte nicht gelesen werden.');
    }
    if (!isSavedPlan(body) || body.id !== id) return fail(400, 'Der Plan hat ein unerwartetes Format.');
    const plan: SavedPlan = { ...body, updatedAt: new Date().toISOString(), updatedBy: authorOf(req) };
    const ifMatch = ifVersionOf(req);
    const res = ifMatch ? await s.setJSON(`plan/${id}`, plan, { onlyIfMatch: ifMatch }) : await s.setJSON(`plan/${id}`, plan);
    if (!res.modified) {
      return fail(409, 'Jemand anderes hat den Plan gerade geändert. Lade die Seite neu, um die neue Fassung zu sehen.');
    }
    await updateJson<PlanMeta[]>(s, INDEX, [], (cur) => [planMeta(plan), ...cur.filter((m) => m.id !== id)]);
    return json(plan, { headers: versionHeaders(res.etag) });
  }

  return fail(405, 'Diese Aktion gibt es hier nicht.');
});

export const config: Config = { path: ['/api/plans', '/api/plans/:id'] };
