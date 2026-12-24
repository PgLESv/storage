import { api } from '#lib/server/http.ts';
import { folders } from '#lib/server/queries.ts';
export const GET = api((e) => folders(e.locals.user));
