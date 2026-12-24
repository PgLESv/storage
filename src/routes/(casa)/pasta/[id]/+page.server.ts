import { error, redirect } from '@sveltejs/kit';
import { Fail } from '#lib/server/config.ts';
import { leaves, pageCount } from '#lib/server/media.ts';
import { children, count, detail, volumes } from '#lib/server/queries.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = async ({ locals, params }) => {
	try {
		const id = Number(params.id), d = detail(id, locals.user), n = d.node;
		if (!n.isFolder && !['comic', 'pdf', 'book'].includes(n.media ?? '')) redirect(303, n.href);
		if (n.media === 'book') return { ...d, items: [], total: 0, pages: [], series: null };
		if (n.kind === 'serie') { const { list, others, ...v } = volumes(id, d.meta.volumes, locals.user); return { ...d, items: [...list, ...others], total: list.length + others.length, pages: null, series: { ...v, count: list.length } }; }
		if (n.isFolder && n.media !== 'gallery') return { ...d, items: children(id, locals.user), total: count(id, locals.user), pages: null, series: null };
		const l = n.isFolder ? leaves(id, locals.user) : null;
		const pages = l ? l.map((x) => ({ src: x.w ? `/thumb/${x.id}?v=${x.v}` : '', ratio: x.w && x.h ? x.w / x.h : 0.7 })) : Array.from({ length: await pageCount({ id, media: n.media, mtime_ms: n.mtime }) }, (_, i) => ({ src: `/tela/${id}/${i + 1}?mini&v=${n.mtime}`, ratio: n.l / n.a }));
		return { ...d, items: n.isFolder ? children(id, locals.user, 1000).filter((c) => c.media !== 'image') : [], total: 0, pages, series: null };
	} catch (e) { if (e instanceof Fail) error(e.status, e.message); throw e; }
};
