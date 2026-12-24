/** Calls the API. Failures become an Error whose message is already written for the user. */
export async function call<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
	let r: Response;
	try { r = await fetch(path, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) }); }
	catch { throw new Error('Sem conexão com o servidor. Tente de novo.'); }
	const j = await r.json().catch(() => null);
	if (r.status === 401) location.reload();
	if (!r.ok) throw new Error(j?.message && r.status < 500 || r.status > 501 && j?.message ? j.message : 'Algo falhou no servidor. Tente de novo.');
	if (r.status === 202 && j?.pending) return call(path, method, body);
	return j as T;
}
/** Reports when an image or video loads or fails. onload and onerror in server HTML would become inline code, which the CSP blocks. */
export const watch = (fail: () => void, ok?: (i: HTMLImageElement) => void) => (el: HTMLImageElement | HTMLMediaElement) => {
	const done = () => ok?.(el as HTMLImageElement);
	el.addEventListener('error', fail); el.addEventListener('load', done);
	if (el instanceof HTMLImageElement ? el.complete && !el.naturalWidth : el.error) fail(); else if (el instanceof HTMLImageElement && el.complete) done();
	return () => { el.removeEventListener('error', fail); el.removeEventListener('load', done); };
};
