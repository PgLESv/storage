import { api, body, ids } from '#lib/server/http.ts';
import { homeOf, move } from '#lib/server/nodes.ts';
export const POST = api(async (e) => {
	const b = await body<{ ids?: number[]; to?: number; back?: { id: number; parent: number }[] }>(e), u = e.locals.user;
	if (b.back) { const back = b.back; ids(back.map((x) => x?.id)); ids(back.map((x) => x?.parent)); for (const x of back) move([x.id], x.parent, u); return; }
	return move(ids(b.ids), b.to ? Number(b.to) : homeOf(u).id, u);
});
