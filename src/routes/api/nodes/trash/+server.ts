import { api, body, ids } from '#lib/server/http.ts';
import { trash } from '#lib/server/nodes.ts';
export const POST = api(async (e) => { const l = ids((await body(e)).ids); trash(l, e.locals.user); });
