import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { userOf } from '#lib/server/auth.ts';
import { startWorker } from '#lib/server/jobs.ts';
import { COOKIE, cookieOptions } from '#lib/server/http.ts';

export const init: ServerInit = () => startWorker();

const open = new Set(['/entrar', '/health']);
/** Single entry point: without a session, only /entrar (sign in) and /health respond. */
export const handle: Handle = async ({ event, resolve }) => {
	const { request, url, cookies } = event, path = url.pathname;
	if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.get('origin') !== url.origin) return new Response('Origem não permitida.', { status: 403 });
	const token = cookies.get(COOKIE), user = userOf(token);
	if (user) {
		event.locals.user = { id: user.id, name: user.name, is_admin: user.is_admin }; event.locals.token = token!;
		if (user.renewed) cookies.set(COOKIE, token!, cookieOptions(url));
	} else if (!open.has(path)) {
		if (request.method !== 'GET' || /^\/(api|raw|thumb|tela)\//.test(path)) return Response.json({ message: 'Sua sessão terminou. Entre de novo.' }, { status: 401 });
		redirect(303, `/entrar?volta=${encodeURIComponent(path + url.search)}`);
	}
	// theme, blur and list view come from cookies so the page arrives right, without flicker
	const theme = cookies.get('tema'), look = `${theme === 'escuro' || theme === 'claro' ? `data-tema="${theme}"` : ''}${cookies.get('desfoque') ? ' data-desfoque' : ''}${cookies.get('lista') ? ' data-lista' : ''}`;
	const r = await resolve(event, { transformPageChunk: ({ html }) => html.replace('%aparencia%', look) });
	if (!r.headers.has('cache-control')) r.headers.set('cache-control', 'private, no-store');
	r.headers.set('cloudflare-cdn-cache-control', 'no-store');   // Cloudflare never caches anything from here, not even images
	r.headers.set('x-content-type-options', 'nosniff');
	r.headers.set('referrer-policy', 'same-origin');
	r.headers.set('cross-origin-resource-policy', 'same-origin');
	return r;
};
