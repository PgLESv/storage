import { api, body, ids } from '#lib/server/http.ts';
import { Fail } from '#lib/server/config.ts';
import { tx } from '#lib/server/db.ts';
import { owned, rename, setOrder, setPrivate, setType } from '#lib/server/nodes.ts';
import { detail, editMeta, setCover } from '#lib/server/queries.ts';
import type { Meta } from '#lib/types.ts';

export const GET = api((e) => detail(Number(e.params.id), e.locals.user));
export const PATCH = api(async (e) => {
	const b = await body<{ name?: string; isPrivate?: boolean; guests?: string[]; coverId?: number; type?: string; order?: number[]; meta?: Partial<Meta> }>(e), id = Number(e.params.id), u = e.locals.user;
	const n = owned(id, u); if (n.parent_id === 1) throw new Fail(403, 'Esta pasta não pode ser alterada.');
	tx(() => {
		if (b.isPrivate !== undefined) setPrivate(id, b.isPrivate === true, u, Array.isArray(b.guests) ? b.guests.map(String) : []);
		if (b.coverId !== undefined) setCover(id, Number(b.coverId), u);
		if (b.type !== undefined) setType(id, String(b.type), u);
		if (b.order !== undefined) setOrder(id, Array.isArray(b.order) && !b.order.length ? [] : ids(b.order), u);
		if (b.meta) editMeta(id, b.meta, u);
		if (b.name !== undefined) rename(id, String(b.name), u);
	});
});
