/**
 * /api/board  GET  Kanban-Board der Gruppe, mit ETag
 * /api/board  PUT  speichern (Gruppenpasswort), mit If-Match gegen gleichzeitige Änderungen (409)
 */
import type { Config } from '@netlify/functions';
import { EMPTY_BOARD, isBoard } from '../../src/shared/board';
import { fail, handle, json, readJsonBody, requirePassword, store, ifVersionOf, versionHeaders } from '../lib/http';

const KEY = 'board';

export default handle(async (req: Request) => {
  const s = store('board');
  if (req.method === 'GET') {
    const res = await s.getWithMetadata(KEY, { type: 'json' });
    return json(res?.data ?? EMPTY_BOARD, { headers: versionHeaders(res?.etag) });
  }
  if (req.method === 'PUT') {
    const denied = await requirePassword(req);
    if (denied) return denied;
    let body: unknown;
    try {
      body = await readJsonBody(req, 2 * 1024 * 1024);
    } catch {
      return fail(400, 'Das Board konnte nicht gelesen werden.');
    }
    if (!isBoard(body)) return fail(400, 'Das Board hat ein unerwartetes Format.');
    const ifMatch = ifVersionOf(req);
    const res = ifMatch ? await s.setJSON(KEY, body, { onlyIfMatch: ifMatch }) : await s.setJSON(KEY, body, { onlyIfNew: true });
    if (!res.modified) return fail(409, 'Jemand anderes hat das Board gerade geändert.');
    return json(body, { headers: versionHeaders(res.etag) });
  }
  return fail(405, 'Diese Aktion gibt es hier nicht.');
});

export const config: Config = { path: '/api/board' };
