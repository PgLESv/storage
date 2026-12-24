import { error, redirect } from '@sveltejs/kit';
import { Fail } from '#lib/server/config.ts';
import { touch } from '#lib/server/compact.ts';
import { fullSize } from '#lib/server/media.ts';
import { cards, detail } from '#lib/server/queries.ts';
import { seen } from '#lib/server/nodes.ts';
import { videoState } from '#lib/server/video.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals, params }) => {
	try {
		const id = Number(params.id), d = detail(id, locals.user), n = seen(id, locals.user);
		if (!d.node.href.startsWith('/ver/')) redirect(303, d.node.href);
		const near = (op: '<' | '>') => cards(`n.parent_id = :p AND NOT n.is_folder AND n.media IN ('image', 'video', 'audio', 'other') AND (n.sort_key, n.id) ${op} (:k, :id)`, { p: n.parent_id, k: n.sort_key, id }, locals.user, `ORDER BY n.sort_key ${op === '<' ? 'DESC' : 'ASC'}, n.id ${op === '<' ? 'DESC' : 'ASC'} LIMIT 1`)[0]?.id ?? null;
		touch([id]);
		return { ...d, full: fullSize(n), video: videoState(n), prev: near('<'), next: near('>') };
	} catch (e) { if (e instanceof Fail) error(e.status, e.message); throw e; }
};
