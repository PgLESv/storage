import { fail, redirect } from '@sveltejs/kit';
import { login, users } from '#lib/server/auth.ts';
import { Fail } from '#lib/server/config.ts';
import { COOKIE, cookieOptions } from '#lib/server/http.ts';
import type { Actions, PageServerLoad } from './$types';

const back = (url: URL) => { const v = url.searchParams.get('volta') ?? '/'; return /^\/(?![/\\])/.test(v) && !v.startsWith('/entrar') ? v : '/'; };
export const load: PageServerLoad = ({ locals, url }) => { if (locals.user) redirect(303, back(url)); return { empty: !users().length, origin: url.origin }; };
export const actions: Actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		const f = await request.formData(), name = String(f.get('name') ?? ''), password = String(f.get('password') ?? '');
		if (!name.trim() || !password) return fail(422, { name, message: 'Preencha o nome e a senha.' });
		let token: string;
		try { token = await login(name, password, getClientAddress()); }
		catch (e) { if (e instanceof Fail) return fail(e.status, { name, message: e.message }); throw e; }
		cookies.set(COOKIE, token, cookieOptions(url));
		redirect(303, back(url));
	}
};
