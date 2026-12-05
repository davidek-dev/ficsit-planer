/**
 * /api/snapshots          GET  Liste der letzten Snapshots (Metadaten)
 * /api/snapshots          POST neuen Snapshot speichern (Gruppenpasswort)
 * /api/snapshots/latest   GET  neuester Snapshot, mit ETag (304, wenn unverändert)
 * /api/snapshots/:id      GET  bestimmter Snapshot
 */
import type { Config, Context } from '@netlify/functions';
import { isSnapshot, metaOf, type SnapshotMeta } from '../../src/shared/snapshot';
import { authorOf, fail, handle, json, readJsonBody, requirePassword, store, updateJson } from '../lib/http';

const KEEP = 20;
const MAX_BYTES = 8 * 1024 * 1024;
const INDEX = 'index';

export default handle(async (req: Request, context: Context) => {
  const s = store('snapshots');
  const id = context.params.id;

  if (req.method === 'GET' && !id) {
    const index = ((await s.get(INDEX, { type: 'json' })) as SnapshotMeta[] | null) ?? [];
    return json(index);
  }

  if (req.method === 'GET') {
    let key = id;
    if (id === 'latest') {
      const index = ((await s.get(INDEX, { type: 'json' })) as SnapshotMeta[] | null) ?? [];
      if (index.length === 0) return fail(404, 'Es wurde noch kein Spielstand synchronisiert.');
      key = index[0].id;
      const etag = `"${key}"`;
      if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { etag } });
    }
    if (!/^[A-Za-z0-9-]+$/.test(key)) return fail(400, 'Ungültige Snapshot-ID.');
    const data = await s.get(`snap/${key}`, { type: 'text' });
    if (!data) return fail(404, 'Diesen Stand gibt es nicht mehr.');
    return new Response(data, {
      headers: { 'content-type': 'application/json; charset=utf-8', etag: `"${key}"`, 'cache-control': 'no-cache' },
    });
  }

  if (req.method === 'POST' && !id) {
    const denied = await requirePassword(req);
    if (denied) return denied;
    let body: unknown;
    try {
      body = await readJsonBody(req, MAX_BYTES);
    } catch (e) {
      return fail(e instanceof Error && e.message === 'too-large' ? 413 : 400, 'Die Daten konnten nicht gelesen werden. Bitte noch einmal synchronisieren.');
    }
    if (!isSnapshot(body)) return fail(400, 'Die Daten haben ein unerwartetes Format. Bitte die Seite neu laden und erneut synchronisieren.');
    const snapshot = {
      ...body,
      id: `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      uploadedBy: authorOf(req),
    };
    await s.setJSON(`snap/${snapshot.id}`, snapshot);
    let removed: SnapshotMeta[] = [];
    await updateJson<SnapshotMeta[]>(s, INDEX, [], (cur) => {
      const next = [metaOf(snapshot), ...cur.filter((m) => m.id !== snapshot.id)];
      removed = next.slice(KEEP);
      return next.slice(0, KEEP);
    });
    await Promise.all(removed.map((m) => s.delete(`snap/${m.id}`)));
    return json(metaOf(snapshot), { status: 201 });
  }

  return fail(405, 'Diese Aktion gibt es hier nicht.');
});

export const config: Config = { path: ['/api/snapshots', '/api/snapshots/:id'] };
