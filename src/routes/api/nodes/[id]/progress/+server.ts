import { api, body } from '#lib/server/http.ts';
import { saveProgress } from '#lib/server/queries.ts';
export const PUT = api(async (e) => { const b = await body<{ locator: string; percent: number }>(e); saveProgress(Number(e.params.id), String(b.locator ?? ''), Number(b.percent), e.locals.user); });
