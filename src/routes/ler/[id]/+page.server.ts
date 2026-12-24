import { error } from '@sveltejs/kit';
import { Fail } from '#lib/server/config.ts';
import { touch } from '#lib/server/compact.ts';
import { fullSize, leaves, pageCount } from '#lib/server/media.ts';
import { seen } from '#lib/server/nodes.ts';
import { detail } from '#lib/server/queries.ts';
import type { PageServerLoad } from './$types';
export type Leaf = { src: string; id: number; page?: number; ratio: number; full?: string };
export const load: PageServerLoad = async ({ locals, params, url }) => {
	try {
		const id = Number(params.id), d = detail(id, locals.user), n = d.node; let pages: Leaf[];
		if (n.isFolder) pages = leaves(id, locals.user).map((l) => ({ src: `/tela/${l.id}?v=${l.v}`, id: l.id, ratio: l.w && l.h ? l.w / l.h : 0.7, full: fullSize({ id: l.id, name: l.name, size: l.size, mtime_ms: l.v }) }));
		else if (n.media === 'image') pages = [{ src: `/tela/${id}?v=${n.mtime}`, id, ratio: n.l / n.a, full: fullSize(seen(id, locals.user)) }];
		else if (n.media === 'comic' || n.media === 'pdf') pages = Array.from({ length: await pageCount({ id, media: n.media, mtime_ms: n.mtime }) }, (_, i) => ({ src: `/tela/${id}/${i + 1}?v=${n.mtime}`, id, page: i + 1, ratio: n.l / n.a }));
		else error(404, 'Não encontrado.');
		if (!pages.length) error(404, 'Não encontrado.');
		touch(pages.map((p) => p.id));   // whoever opens the work has seen all of it
		return { ...d, pages, start: Math.min(pages.length, Math.max(1, Math.floor(Number(url.searchParams.get('p')) || Number(d.progress?.locator) || 1))) };
	} catch (e) { if (e instanceof Fail) error(e.status, e.message); throw e; }
};
