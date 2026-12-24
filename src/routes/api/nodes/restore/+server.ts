import { api, body, ids } from '#lib/server/http.ts';
import { restore } from '#lib/server/nodes.ts';
export const POST = api(async (e) => { const b = await body<{ ids: number[]; to?: number }>(e), l = ids(b.ids); return { to: l.map((id) => restore(id, e.locals.user, b.to ? Number(b.to) : undefined))[0] }; });
