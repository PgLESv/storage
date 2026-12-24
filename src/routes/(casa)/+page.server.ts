import { shelves } from '#lib/server/queries.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals, url }) => { const mine = !url.searchParams.has('outros'); return { mine, shelves: shelves(locals.user, mine) }; };
