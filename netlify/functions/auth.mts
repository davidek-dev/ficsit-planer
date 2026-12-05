/**
 * /api/auth  POST  prüft das Gruppenpasswort (Header x-group-password).
 */
import type { Config } from '@netlify/functions';
import { handle, json, requirePassword } from '../lib/http';

export default handle(async (req: Request) => (await requirePassword(req)) ?? json({ ok: true }));

export const config: Config = { path: '/api/auth', method: 'POST' };
