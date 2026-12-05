/**
 * Gemeinsame Helfer für die Netlify Functions.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { getStore, type Store } from '@netlify/blobs';

export const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache', ...init.headers },
  });

/**
 * Versionskennung eines Blobs für die App. Steht zusätzlich in x-version, weil das CDN den
 * ETag-Header bei komprimierten Antworten umschreiben kann (W/"…"); dann schlug jedes
 * If-Match fehl und Änderungen wurden auf einen alten Stand angewendet.
 */
export const versionHeaders = (etag: string | undefined | null): Record<string, string> =>
  etag ? { etag, 'x-version': etag } : {};

/** Gewünschte Ausgangsversion beim Schreiben: x-if-version, sonst If-Match (ohne W/-Präfix) */
export const ifVersionOf = (req: Request): string | null => {
  const v = req.headers.get('x-if-version') || req.headers.get('if-match');
  return v ? v.replace(/^W\//, '') : null;
};

/** Fehlertexte sind für Menschen gedacht und werden in der App direkt angezeigt. */
export const fail = (status: number, message: string) => json({ error: message }, { status });

export const store = (name: 'snapshots' | 'plans' | 'factories' | 'board'): Store => getStore({ name, consistency: 'strong' });

const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/**
 * Prüft das Gruppenpasswort aus dem Header x-group-password gegen die
 * Umgebungsvariable GROUP_PASSWORD. Gibt eine Fehlerantwort zurück oder null.
 */
export async function requirePassword(req: Request): Promise<Response | null> {
  const expected = process.env.GROUP_PASSWORD;
  if (!expected) return fail(500, 'Auf dem Server ist noch kein Gruppenpasswort eingerichtet. David muss GROUP_PASSWORD in Netlify setzen.');
  const given = req.headers.get('x-group-password') ?? '';
  if (given && timingSafeEqual(hash(given), hash(expected))) return null;
  // Kleine Verzögerung bremst Rateversuche
  await new Promise((r) => setTimeout(r, 800));
  return fail(401, 'Das Gruppenpasswort stimmt nicht. Gib es unter Einstellungen erneut ein.');
}

/** Name der Person, die schreibt (vom Gerät gemerkt), auf sinnvolle Länge gekürzt */
export const authorOf = (req: Request) => (req.headers.get('x-user-name') ?? '').trim().slice(0, 40) || 'Unbekannt';

export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > maxBytes) throw new Error('too-large');
  const text = await req.text();
  if (text.length > maxBytes) throw new Error('too-large');
  return JSON.parse(text);
}

/**
 * Liest ein JSON-Blob, wendet `update` an und schreibt nur, wenn sich das Blob
 * zwischendurch nicht geändert hat. Bei gleichzeitigen Änderungen wird neu versucht.
 */
export async function updateJson<T>(s: Store, key: string, initial: T, update: (cur: T) => T): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await s.getWithMetadata(key, { type: 'json' });
    const next = update((cur?.data as T | undefined) ?? initial);
    const res = cur?.etag ? await s.setJSON(key, next, { onlyIfMatch: cur.etag }) : await s.setJSON(key, next, { onlyIfNew: true });
    if (res.modified) return next;
  }
  throw new Error('Konnte nicht speichern, weil gleichzeitig jemand anderes geschrieben hat.');
}

/** Fängt unerwartete Fehler ab, damit nie eine technische Meldung beim Nutzer landet */
export const handle = <A extends unknown[]>(fn: (...args: A) => Promise<Response>) => async (...args: A): Promise<Response> => {
  try {
    return await fn(...args);
  } catch (e) {
    console.error(e);
    return fail(500, 'Der Server hat gerade ein Problem. Versuche es in einer Minute noch einmal.');
  }
};
