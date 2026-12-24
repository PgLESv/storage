import { admin, api, body } from '#lib/server/http.ts';
import { provision, setDisabled, users } from '#lib/server/auth.ts';
import { Fail } from '#lib/server/config.ts';
export const PATCH = api(async (e) => {
	admin(e); const b = await body<{ disabled?: boolean; reset?: boolean }>(e), u = users().find((x) => x.id === Number(e.params.id));
	if (!u) throw new Fail(404, 'Conta não encontrada.');
	if (u.id === e.locals.user.id) throw new Fail(422, 'Para a sua própria conta, use “Trocar senha”.');
	if (b.disabled !== undefined) setDisabled(u.id, b.disabled === true);
	if (b.reset) return { password: await provision(u.name, false, false) };
});
