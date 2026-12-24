import { folders, trashList } from '#lib/server/queries.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals }) => ({ items: trashList(locals.user), folders: folders(locals.user), now: Date.now() });
