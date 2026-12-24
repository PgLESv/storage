import { api, LONG, sendFile } from '#lib/server/http.ts';
import { thumbFile } from '#lib/server/media.ts';
import { seen } from '#lib/server/nodes.ts';
export const GET = api((e) => { const n = seen(Number(e.params.id), e.locals.user); return sendFile(e, thumbFile(n.id), `${n.id}.webp`, { cache: LONG }); });
