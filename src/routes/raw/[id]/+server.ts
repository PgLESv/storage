import { api, sendFile } from '#lib/server/http.ts';
import { Fail } from '#lib/server/config.ts';
import { pathOf, seen } from '#lib/server/nodes.ts';
import { videoFile } from '#lib/server/video.ts';
export const GET = api((e) => {
	const n = seen(Number(e.params.id), e.locals.user);
	if (n.is_folder) throw new Fail(404, 'Não encontrado.');
	if (e.url.searchParams.has('tela') && n.media === 'video') return sendFile(e, videoFile(n), 'video.mp4');   // the converted copy
	return sendFile(e, pathOf(n.id), n.name, { download: e.url.searchParams.has('baixar') });
});
