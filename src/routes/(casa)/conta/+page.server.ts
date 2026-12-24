import { redirect } from '@sveltejs/kit';
import { logout } from '#lib/server/auth.ts';
import { COOKIE } from '#lib/server/http.ts';
import type { Actions } from './$types';
export const actions: Actions = { sair: ({ locals, cookies }) => { logout(locals.token); cookies.delete(COOKIE, { path: '/' }); redirect(303, '/entrar'); } };
