/**
 * Leichter lokaler Ersatz für "netlify dev": startet einen lokalen Blobs-Speicher
 * (Ordner .netlify/dev-blobs) und leitet /api/* an die Netlify Functions weiter.
 * Vite leitet /api im Entwicklungsmodus hierher (siehe vite.config.ts).
 *
 * Aufruf: npm run dev:api   (in einem zweiten Terminal neben npm run dev)
 * Passwort lokal: GROUP_PASSWORD aus der Umgebung, sonst "dev".
 */
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setEnvironmentContext } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import type { Config, Context } from '@netlify/functions';

const PORT = 8787;
const BLOBS_PORT = 8788;
const token = 'local-dev';
process.env.GROUP_PASSWORD ??= 'dev';

const blobs = new BlobsServer({ directory: resolve(import.meta.dirname, '../.netlify/dev-blobs'), port: BLOBS_PORT, token });
await blobs.start();
setEnvironmentContext({ edgeURL: `http://localhost:${BLOBS_PORT}`, uncachedEdgeURL: `http://localhost:${BLOBS_PORT}`, siteID: 'local', token });

type Fn = { default: (req: Request, ctx: Context) => Promise<Response>; config: Config };
const fns: Fn[] = await Promise.all([
  import('../netlify/functions/snapshots.mts'),
  import('../netlify/functions/plans.mts'),
  import('../netlify/functions/auth.mts'),
  import('../netlify/functions/factories.mts'),
  import('../netlify/functions/board.mts'),
]);

/** Pfadmuster wie "/api/plans/:id" in einen Matcher übersetzen */
const routes = fns.flatMap((fn) => {
  const paths = Array.isArray(fn.config.path) ? fn.config.path : fn.config.path ? [fn.config.path] : [];
  return paths.map((p) => ({ fn, keys: [...p.matchAll(/:(\w+)/g)].map((m) => m[1]), re: new RegExp(`^${p.replace(/:\w+/g, '([^/]+)')}$`) }));
});

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const route = routes.find((r) => r.re.test(url.pathname));
  if (!route) { res.writeHead(404).end(); return; }
  const m = url.pathname.match(route.re)!;
  const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const request = new Request(url, {
    method: req.method, headers: req.headers as Record<string, string>,
    body: ['GET', 'HEAD'].includes(req.method ?? 'GET') ? undefined : Buffer.concat(chunks),
  });
  let response: Response;
  try {
    response = await route.fn.default(request, { params } as unknown as Context);
  } catch (e) {
    console.error(e);
    response = new Response(JSON.stringify({ error: String(e) }), { status: 500 });
  }
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(PORT, () => console.log(`API läuft auf http://localhost:${PORT} (Passwort: ${process.env.GROUP_PASSWORD})`));
