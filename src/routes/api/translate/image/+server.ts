import { api, body, patient } from '#lib/server/http.ts';
import { Fail } from '#lib/server/config.ts';
import { pageSource } from '#lib/server/pages.ts';
import { namesFor } from '#lib/server/queries.ts';
import { translateArea, translatePage } from '#lib/server/translate.ts';
import type { Area } from '#lib/types.ts';
export const POST = api(async (e) => {
	const b = await body<{ id: number; page?: number; area?: number[]; to: string }>(e), to = b.to === 'en' ? 'en' : 'pt';
	const s = await pageSource(Number(b.id), b.page ? Number(b.page) : undefined, e.locals.user), names = namesFor(Number(b.id), e.locals.user);
	if (!b.area) return patient(translatePage(s.path, s.key, to, s.pdf, names).then((blocks) => ({ blocks })));
	const a = Array.isArray(b.area) ? b.area.map((v) => Math.round(Math.min(1, Math.max(0, Number(v))) * 1000) / 1000) : [];
	if (a.length !== 4 || !a.every(Number.isFinite) || a[2] - a[0] < 0.005 || a[3] - a[1] < 0.005) throw new Fail(422, 'Marque uma área maior.');
	return patient(translateArea(s.path, s.key, a as Area, to, names).then((blocks) => ({ blocks })));
});
