import { knownTags, search } from '#lib/server/queries.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals, url }) => { const q = (url.searchParams.get('q') ?? '').slice(0, 200), found = search(q, locals.user); return { q: q.trim(), found: found.slice(0, 200), more: found.length > 200, tags: found.length ? [] : knownTags(locals.user) }; };
