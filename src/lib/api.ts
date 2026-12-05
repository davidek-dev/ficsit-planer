/**
 * Zugriff auf die Netlify Functions. Fehler kommen als ApiError mit
 * verständlicher Meldung (vom Server oder hier formuliert).
 */
import { getSettings } from './settings';
import type { Snapshot, SnapshotMeta } from '../shared/snapshot';
import type { PlanMeta, SavedPlan } from '../shared/plan';
import type { FactoryOverrides } from '../shared/factories';
import type { MapData } from '../shared/map';
import { normalizeBoard, type Board } from '../shared/board';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}, write = false): Promise<{ data: T; etag: string | null; status: number }> {
  const headers = new Headers(init.headers);
  if (write) {
    const { password, userName } = getSettings();
    headers.set('x-group-password', password);
    headers.set('x-user-name', userName);
    headers.set('content-type', 'application/json');
  }
  let res: Response;
  try {
    res = await fetch(path, { cache: 'no-store', ...init, headers });
  } catch {
    throw new ApiError(0, 'Keine Verbindung zum Server. Prüfe deine Internetverbindung und versuche es gleich noch einmal.');
  }
  if (res.status === 304) return { data: undefined as T, etag: res.headers.get('etag'), status: 304 };
  if (!res.ok) {
    let message = 'Da ist etwas schiefgelaufen. Versuche es gleich noch einmal.';
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch { /* keine JSON-Antwort */ }
    throw new ApiError(res.status, message);
  }
  return { data: (await res.json()) as T, etag: res.headers.get('x-version') ?? res.headers.get('etag'), status: res.status };
}

let latestEtag: string | null = null;
let latestCache: Snapshot | null = null;

export const api = {
  /** Neuester Snapshot; nutzt ETag, damit unveränderte Daten nicht neu geladen werden */
  async latestSnapshot(): Promise<Snapshot | null> {
    try {
      const res = await request<Snapshot>('/api/snapshots/latest', { headers: latestEtag ? { 'if-none-match': latestEtag } : {} });
      if (res.status === 304) return latestCache;
      latestEtag = res.etag;
      latestCache = res.data;
      return res.data;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  latestMap: () => request<MapData>('/api/snapshots/latest/map').then((r) => r.data),
  snapshots: () => request<SnapshotMeta[]>('/api/snapshots').then((r) => r.data),
  snapshot: (id: string) => request<Snapshot>(`/api/snapshots/${id}`).then((r) => r.data),
  uploadSnapshot: (s: Snapshot) =>
    request<SnapshotMeta>('/api/snapshots', { method: 'POST', body: JSON.stringify(s) }, true).then((r) => r.data),
  plans: () => request<PlanMeta[]>('/api/plans').then((r) => r.data),
  plan: (id: string) => request<SavedPlan>(`/api/plans/${id}`),
  savePlan: (p: SavedPlan, etag?: string | null) =>
    request<SavedPlan>(`/api/plans/${p.id}`, { method: 'PUT', body: JSON.stringify(p), headers: etag ? { 'if-match': etag, 'x-if-version': etag } : {} }, true),
  deletePlan: (id: string) => request<{ ok: true }>(`/api/plans/${id}`, { method: 'DELETE' }, true),
  factories: () => request<FactoryOverrides>('/api/factories'),
  saveFactories: (o: FactoryOverrides, etag?: string | null) =>
    request<FactoryOverrides>('/api/factories', { method: 'PUT', body: JSON.stringify(o), headers: etag ? { 'if-match': etag, 'x-if-version': etag } : {} }, true),
  board: () => request<Board>('/api/board').then((r) => ({ ...r, data: normalizeBoard(r.data) })),
  saveBoard: (b: Board, etag?: string | null) =>
    request<Board>('/api/board', { method: 'PUT', body: JSON.stringify(b), headers: etag ? { 'if-match': etag, 'x-if-version': etag } : {} }, true),
  checkPassword: () => request<{ ok: true }>('/api/auth', { method: 'POST', body: '{}' }, true),
};
