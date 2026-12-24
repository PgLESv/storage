import { api, body, ids } from '#lib/server/http.ts';
import { purge } from '#lib/server/nodes.ts';
export const POST = api(async (e) => { const l = ids((await body(e)).ids); for (const id of l) purge(id, e.locals.user); });
