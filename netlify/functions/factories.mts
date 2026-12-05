/**
 * /api/factories  GET  Fabrik-Angaben der Gruppe (Namen, Status, Zuordnungen), mit ETag
 * /api/factories  PUT  speichern (Gruppenpasswort), mit If-Match gegen gleichzeitige Änderungen
 */
import type { Config } from '@netlify/functions';
import { EMPTY_OVERRIDES, isOverrides } from '../../src/shared/factories';
import { fail, handle, json, readJsonBody, requirePassword, store, ifVersionOf, versionHeaders } from '../lib/http';

const KEY = 'overrides';

export default handle(async (req: Request) => {
  const s = store('factories');
  if (req.method === 'GET') {
    const res = await s.getWithMetadata(KEY, { type: 'json' });
    return json(res?.data ?? EMPTY_OVERRIDES, { headers: versionHeaders(res?.etag) });
  }
  if (req.method === 'PUT') {
    const denied = await requirePassword(req);
    if (denied) return denied;
    let body: unknown;
    try {
      body = await readJsonBody(req, 1024 * 1024);
    } catch {
      return fail(400, 'Die Fabrik-Angaben konnten nicht gelesen werden.');
    }
    if (!isOverrides(body)) return fail(400, 'Die Fabrik-Angaben haben ein unerwartetes Format.');
    const ifMatch = ifVersionOf(req);
    const res = ifMatch ? await s.setJSON(KEY, body, { onlyIfMatch: ifMatch }) : await s.setJSON(KEY, body);
    if (!res.modified) return fail(409, 'Jemand anderes hat gerade die Fabriken geändert. Lade die Seite neu und versuche es noch einmal.');
    return json(body, { headers: versionHeaders(res.etag) });
  }
  return fail(405, 'Diese Aktion gibt es hier nicht.');
});

export const config: Config = { path: '/api/factories' };
