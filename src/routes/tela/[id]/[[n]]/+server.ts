import { extname } from 'node:path';
import { api, LONG, sendFile } from '#lib/server/http.ts';
import { forScreen, miniature } from '#lib/server/media.ts';
import { pageSource } from '#lib/server/pages.ts';
export const GET = api(async (e) => {
	const s = await pageSource(Number(e.params.id), e.params.n ? Number(e.params.n) : undefined, e.locals.user);
	const file = e.url.searchParams.has('mini') ? await miniature(s.path, s.key) : await forScreen(s.path, s.key);
	return sendFile(e, file, `pagina${extname(file)}`, { cache: LONG });
});
