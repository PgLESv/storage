import { api } from '#lib/server/http.ts';
import { seen } from '#lib/server/nodes.ts';
import { children, PAGE } from '#lib/server/queries.ts';
export const GET = api((e) => { const id = Number(e.params.id); seen(id, e.locals.user); return children(id, e.locals.user, PAGE, Math.max(0, Math.floor(Number(e.url.searchParams.get('offset')) || 0))); });
