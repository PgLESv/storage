import { error } from '@sveltejs/kit';
import { Fail } from '#lib/server/config.ts';
import { detail } from '#lib/server/queries.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals, params }) => {
	try { const d = detail(Number(params.id), locals.user); if (d.node.media !== 'book') error(404, 'Não encontrado.'); return d; }
	catch (e) { if (e instanceof Fail) error(e.status, e.message); throw e; }
};
