import { api, body } from '#lib/server/http.ts';
import { changePassword } from '#lib/server/auth.ts';
export const POST = api(async (e) => { const b = await body(e); await changePassword(e.locals.user, String(b.current ?? ''), String(b.next ?? ''), e.locals.token); });
