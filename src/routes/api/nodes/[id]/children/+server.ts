import { api } from '#lib/server/http.ts';
import { seen } from '#lib/server/nodes.ts';
import { children, PAGE, toOrder } from '#lib/server/queries.ts';
export const GET = api((e) => { const id = Number(e.params.id); seen(id, e.locals.user); if (e.url.searchParams.has('ordem')) return toOrder(id, e.locals.user); return children(id, e.locals.user, PAGE, Math.max(0, Math.floor(Number(e.url.searchParams.get('offset')) || 0))); });
