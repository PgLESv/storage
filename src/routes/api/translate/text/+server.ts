import { api, body, patient } from '#lib/server/http.ts';
import { Fail } from '#lib/server/config.ts';
import { namesFor } from '#lib/server/queries.ts';
import { translateText } from '#lib/server/translate.ts';
export const POST = api(async (e) => {
	const b = await body<{ id: number; text: string; to: string }>(e), text = String(b.text ?? '').trim();
	if (!text || text.length > 4000) throw new Fail(422, 'Selecione um trecho menor, de até 4.000 caracteres.');
	return patient(translateText(text, b.to === 'en' ? 'en' : 'pt', namesFor(Number(b.id), e.locals.user)).then((tr) => ({ tr })));
});
