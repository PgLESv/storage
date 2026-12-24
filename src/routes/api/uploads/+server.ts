import { api, body } from '#lib/server/http.ts';
import { pending, start } from '#lib/server/uploads.ts';
export const GET = api((e) => pending(e.locals.user));
export const POST = api(async (e) => start(await body<Parameters<typeof start>[0]>(e), e.locals.user));
