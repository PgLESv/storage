import { Readable } from 'node:stream';
import type { ReadableStream as NodeStream } from 'node:stream/web';
import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http.ts';
import { append, cancel, status } from '#lib/server/uploads.ts';
export const GET = api((e) => status(e.params.id!, e.locals.user));
export const DELETE = api((e) => cancel(e.params.id!, e.locals.user));
export const PUT = api(async (e) => {
	const b = e.request.body, r = await append(e.params.id!, Number(e.url.searchParams.get('offset')), b && Readable.fromWeb(b as unknown as NodeStream), e.locals.user);
	return 'conflict' in r ? json(r, { status: 409 }) : r;
});
