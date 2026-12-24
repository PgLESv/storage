import { byArtist } from '#lib/server/queries.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals, url }) => { const name = (url.searchParams.get('nome') ?? '').trim().slice(0, 200); return { name, ...byArtist(name, locals.user) }; };
