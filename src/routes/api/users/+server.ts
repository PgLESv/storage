import { admin, api, body } from '#lib/server/http.ts';
import { provision, users } from '#lib/server/auth.ts';
/** The other active accounts, to choose whom to share a folder with. */
export const GET = api((e) => users().filter((u) => !u.disabled_at && u.id !== e.locals.user.id).map((u) => u.name));
export const POST = api(async (e) => { admin(e); return { password: await provision(String((await body(e)).name ?? ''), false, true) }; });
