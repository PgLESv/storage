import { freeBytes, libraryReady } from '#lib/server/nodes.ts';
import { MIN_FREE } from '#lib/server/config.ts';
import { get } from '#lib/server/db.ts';
export function GET() {
	const ok = libraryReady() && !!get('SELECT 1 FROM node WHERE id = 1') && freeBytes() > MIN_FREE / 2;
	return new Response(ok ? 'ok' : 'com problema', { status: ok ? 200 : 503 });
}
