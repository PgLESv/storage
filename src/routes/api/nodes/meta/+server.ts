import { api, body, ids } from '#lib/server/http.ts';
import { tx } from '#lib/server/db.ts';
import { editMeta } from '#lib/server/queries.ts';
import type { Meta } from '#lib/types.ts';
/** The same details on several items. Only the fields sent are changed; tags are added to the existing ones. */
export const POST = api(async (e) => { const b = await body<{ ids: number[]; meta?: Partial<Meta> }>(e), l = ids(b.ids); tx(() => { for (const id of l) editMeta(id, b.meta ?? {}, e.locals.user, true); }); });
