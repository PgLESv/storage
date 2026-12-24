import { createReadStream, statSync } from 'node:fs';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { json, type RequestEvent } from '@sveltejs/kit';
import { Fail } from './config.ts';

export const COOKIE = 'sessao';
export const cookieOptions = (url: URL) => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure: url.protocol === 'https:', maxAge: 30 * 86_400 });

/** Answers with JSON and turns Fail into a message for the user. */
export const api = <E extends RequestEvent>(fn: (e: E) => unknown) => async (e: E): Promise<Response> => {
	try { const r = await fn(e); return r instanceof Response ? r : json(r ?? { ok: true }); }
	catch (x) { if (x instanceof Fail) return json({ message: x.message }, { status: x.status }); throw x; }
};
export async function body<T = Record<string, unknown>>(e: RequestEvent): Promise<T> {
	// Forms cannot send this type, so a button inside a malicious EPUB never reaches the API
	const b = e.request.headers.get('content-type')?.startsWith('application/json') ? await e.request.json().catch(() => null) : null;
	if (!b || typeof b !== 'object') throw new Fail(400, 'Pedido inválido.');
	return b as T;
}
export function ids(v: unknown) {
	if (Array.isArray(v) && v.length > 5000) throw new Fail(400, 'São no máximo 5.000 itens por vez. Para apagar uma pasta inteira, use Apagar pasta.');
	if (!Array.isArray(v) || !v.length || !v.every((x) => Number.isSafeInteger(x))) throw new Fail(400, 'Pedido inválido.');
	return v as number[];
}
export const admin = (e: RequestEvent) => { if (!e.locals.user.is_admin) throw new Fail(404, 'Não encontrado.'); };

// Only these types open inside the site. HTML, SVG and the rest download, so a file never runs as one of our pages
const inline: Record<string, string> = {
	jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp',
	mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', aac: 'audio/aac', pdf: 'application/pdf'
};
export function sendFile(e: RequestEvent, path: string, name: string, o: { download?: boolean; cache?: string } = {}) {
	const s = statSync(path, { throwIfNoEntry: false }); if (!s?.isFile()) throw new Fail(404, 'O arquivo não está mais no disco.');
	const type = inline[extname(name).slice(1).toLowerCase()], etag = `"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`;
	const h = new Headers({
		'content-type': type ?? 'application/octet-stream', 'accept-ranges': 'bytes', etag, 'cache-control': o.cache ?? 'private, no-cache',
		'content-disposition': `${type && !o.download ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`
	});
	if (type !== 'application/pdf') h.set('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'");   // the browser's PDF viewer does not open in a sandbox
	if (e.request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: h });
	let start = 0, end = s.size - 1, status = 200;
	const m = /^bytes=(\d*)-(\d*)$/.exec(e.request.headers.get('range') ?? ''), same = e.request.headers.get('if-range');
	if (m && (m[1] || m[2]) && (!same || same === etag)) {
		if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]); } else start = Math.max(0, s.size - +m[2]);
		if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${s.size}` } });
		status = 206; h.set('content-range', `bytes ${start}-${end}/${s.size}`);
	}
	h.set('content-length', String(s.size ? end - start + 1 : 0));
	if (e.request.method === 'HEAD' || !s.size) return new Response(null, { status, headers: h });
	return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, { status, headers: h });
}
export const LONG = 'private, max-age=31536000, immutable';   // addresses with ?v= change when the file changes
/** Cloudflare cuts slow responses: after 60 s this answers 202 and the browser asks again. The work goes on. */
export async function patient<T>(p: Promise<T>) {
	let t: NodeJS.Timeout; const late = new Promise<null>((r) => { t = setTimeout(() => r(null), 60_000); });
	try { const r = await Promise.race([p, late]); return r === null ? json({ pending: true }, { status: 202 }) : r; } finally { clearTimeout(t!); }
}
