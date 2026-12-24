import { api, body } from '#lib/server/http.ts';
import { createFolder, homeOf } from '#lib/server/nodes.ts';
export const POST = api(async (e) => {
	const b = await body<{ parentId?: number; name: string; isPrivate?: boolean }>(e);
	return { id: createFolder(b.parentId ? Number(b.parentId) : homeOf(e.locals.user).id, String(b.name ?? ''), b.isPrivate === true, e.locals.user) };
});
