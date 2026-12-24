import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import sharp from 'sharp';
import { extract, readEntry } from './archive.ts';
import { original } from './compact.ts';
import { Fail, FFMPEG, PAGES, PYTHON, THUMBS, VIDEOS } from './config.ts';
import { all, get, run, tx } from './db.ts';
import { exec } from './exec.ts';
import { enqueue, formats, markVolumes, mediaOf, pathOf, reindex, sortKey, visible, type Node } from './nodes.ts';
import type { User } from './auth.ts';
import { plan, probe } from './video.ts';

sharp.cache(false);
const pdfTool = join(process.cwd(), 'ocr/pdf.py');
// At most two PDFs rendering at once: the details page asks for 24 thumbnails in one go
let free = 2; const line: (() => void)[] = [];
export async function pdf(...a: string[]) {
	if (free) free--; else await new Promise<void>((r) => line.push(r));
	try { return await exec(PYTHON, [pdfTool, ...a], { timeout: 60_000 }); } finally { const next = line.shift(); if (next) next(); else free++; }
}
export const thumbFile = (id: number) => join(THUMBS, `${id}.webp`);

/* Metadata */
export const fields = ['title', 'title_tr', 'creators', 'series', 'series_index', 'language', 'publisher', 'published', 'description', 'rtl', 'pages', 'names', 'artist', 'handle', 'link', 'event', 'status', 'volumes'] as const;
export type Meta = Partial<Record<(typeof fields)[number], string | number | null>>;
/** byHand marks the fields as edited; automatic reading never touches them. */
export function saveMeta(id: number, m: Meta, byHand = false) {
	tx(() => {
		run('INSERT OR IGNORE INTO metadata (node_id) VALUES (?)', id);
		const edited = new Set<string>(JSON.parse(get<{ edited: string }>('SELECT edited FROM metadata WHERE node_id = ?', id)!.edited));
		for (const f of fields) {
			const v = m[f];
			if (v === undefined || (!byHand && (v === null || v === '' || edited.has(f)))) continue;
			run(`UPDATE metadata SET ${f} = ? WHERE node_id = ?`, v === '' ? (f === 'rtl' ? 0 : null) : v, id);
			if (byHand) edited.add(f);
		}
		if (byHand) run('UPDATE metadata SET edited = ? WHERE node_id = ?', JSON.stringify([...edited]), id);
		reindex(id);
	});
}
const xml = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, processEntities: true });
type X = Record<string, unknown>;
const list = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const text = (v: unknown): string => String((typeof v === 'object' && v ? (v as X)['#text'] : v) ?? '').trim().slice(0, 5000);
const num = (s: string | undefined) => (s?.trim() && Number.isFinite(Number(s)) ? Number(s) : null);
const unescape = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };   // "100%.jpg" is not a valid address, but it exists
const stripTags = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function parseOpf(src: string): { meta: Meta; cover?: string } {
	const p = (xml.parse(src).package ?? {}) as X, m = (p.metadata ?? {}) as X, items = list((p.manifest as X)?.item) as X[];
	const metas = list(m.meta) as X[], named = (n: string) => metas.find((x) => x['@_name'] === n)?.['@_content'] as string | undefined;
	const coverId = named('cover');
	const cover = items.find((i) => String(i['@_properties'] ?? '').split(' ').includes('cover-image')) ?? items.find((i) => i['@_id'] === coverId && String(i['@_media-type']).startsWith('image/'));
	return {
		meta: {
			title: text(list(m.title)[0]), creators: list(m.creator).map(text).filter(Boolean).join(', '), language: text(list(m.language)[0]).toLowerCase(),
			publisher: text(list(m.publisher)[0]), published: text(list(m.date)[0]).slice(0, 10), description: stripTags(text(list(m.description)[0])),
			series: named('calibre:series') ?? '', series_index: num(named('calibre:series_index')),
			rtl: (p.spine as X)?.['@_page-progression-direction'] === 'rtl' ? 1 : null
		},
		cover: cover && unescape(String(cover['@_href']))
	};
}
export function parseComicInfo(src: string): Meta {
	const c = (xml.parse(src).ComicInfo ?? {}) as X, t = (k: string) => text(c[k]);
	return {
		title: t('Title') || t('Series'), series: t('Series'), series_index: num(t('Number')), creators: t('Writer') || t('Penciller'), artist: t('Writer') && t('Penciller') !== t('Writer') ? t('Penciller') : '', publisher: t('Publisher'),
		published: t('Year'), language: t('LanguageISO').toLowerCase(), description: t('Summary'), rtl: t('Manga') === 'YesAndRightToLeft' ? 1 : null
	};
}
/** "[Author] Title" or "Author - Title" */
export function guess(name: string): Meta {
	const s = name.replace(/\s*[([](digital|scan|raw|artbook|画集)[^)\]]*[)\]]/gi, '').trim(), m = /^\[([^\]]+)\]\s*(.+)$/.exec(s) ?? /^(.+?)\s+-\s+(.+)$/.exec(s);
	return m ? { creators: m[1].trim(), title: m[2].trim() } : { title: s };
}

/* Thumbnails */
const lum = (c: number[]) => { const [x, y, z] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
const INK = lum([0x16, 0x20, 0x5b]) + 0.05;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** White (true) or indigo text on this color. */
export const lightText = (hex: string) => 1.05 / (lum(rgb(hex)) + 0.05) >= 4.5;
/** Band color with 4.5:1 contrast. Mid tones suit neither white nor indigo, so they are darkened until white works. */
export function readable(r: number, g: number, b: number) {
	let c = [r, g, b];
	while ((lum(c) + 0.05) / INK < 4.5 && 1.05 / (lum(c) + 0.05) < 4.5) c = c.map((v) => Math.floor(v * 0.94));
	return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
export async function makeThumb(id: number, src: string | Buffer) {
	const tmp = thumbFile(id) + '.tmp', { width, height } = await sharp(src, { failOn: 'none' }).autoOrient().resize(480, 640, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toFile(tmp);
	const { dominant: d } = await sharp(tmp).stats();
	renameSync(tmp, thumbFile(id));
	run('UPDATE node SET width = ?, height = ?, color = ? WHERE id = ?', width, height, readable(d.r, d.g, d.b), id);
}
const frame = (path: string, at: number) => exec(FFMPEG, ['-v', 'error', '-protocol_whitelist', 'file,crypto,data', '-format_whitelist', formats, '-ss', String(at), '-i', path, '-frames:v', '1', '-vf', 'scale=960:-2', '-f', 'image2pipe', '-c:v', 'png', '-'], { timeout: 60_000 });

/** Reads the metadata and builds the thumbnail of an item. */
export async function processNode(n: Node) {
	const path = n.media === 'image' ? await original(n.id) : pathOf(n.id);
	if (n.is_folder) {
		const info = join(path, 'ComicInfo.xml');
		if (existsSync(info) && statSync(info).size < 1e6) { const { readFile } = await import('node:fs/promises'); run("UPDATE node SET media = 'gallery' WHERE id = ? AND media IS NULL", n.id); saveMeta(n.id, parseComicInfo(await readFile(info, 'utf8'))); }
		return;
	}
	if (n.media === 'image') {
		try { await makeThumb(n.id, path); } catch (e) { const f = await frame(path, 0).catch(() => null); if (!f?.length) throw e; await makeThumb(n.id, f); }   // HEIC: sharp cannot open it, ffmpeg can
		if (n.parent_id) markVolumes(n.parent_id);
	}
	if (n.media === 'video') {
		if (plan(await probe(path), n.name)) enqueue('convert', n.id);
		let f = await frame(path, 3); if (!f.length) f = await frame(path, 0); if (f.length) await makeThumb(n.id, f);
	}
	if (n.media === 'pdf') {
		const i = JSON.parse((await pdf('info', path)).toString()) as { pages: number; title?: string; author?: string };
		saveMeta(n.id, { pages: i.pages, title: i.title, creators: i.author });
		await makeThumb(n.id, await pageFile(n, 1));
	}
	if (n.media === 'comic') {
		const reading = existsSync(cacheDir(n)), p = await comicPages(n);
		if (!p.files.length) throw new Fail(422, 'Nenhuma página encontrada.');
		saveMeta(n.id, { ...guess(n.name.slice(0, -extname(n.name).length)), pages: p.files.length });
		const info = await readEntry(path, 'ComicInfo.xml', 1e6).catch(() => null);
		if (info) saveMeta(n.id, parseComicInfo(info.toString('utf8')));
		await makeThumb(n.id, p.files[0]);
		if (!reading) rmSync(cacheDir(n), { recursive: true, force: true });   // the pages come back when someone opens it
	}
	if (n.media === 'book' && /\.epub$/i.test(n.name)) {
		const c = xml.parse((await readEntry(path, 'META-INF/container.xml', 1e6)).toString('utf8')) as X;
		const opf = String((list(((c.container as X)?.rootfiles as X)?.rootfile)[0] as X)?.['@_full-path'] ?? '');
		const { meta, cover } = parseOpf((await readEntry(path, opf, 8e6)).toString('utf8'));
		saveMeta(n.id, meta);
		if (cover) await makeThumb(n.id, await readEntry(path, join(opf, '..', cover).replaceAll('\\', '/')));
	}
}

/* Pages: artbook folders, CBZ and PDF all go through here, for the reader and the translator */
type Cached = Pick<Node, 'id' | 'media' | 'mtime_ms'>;
const cacheDir = (n: Cached) => join(PAGES, `${n.id}-${n.mtime_ms}`);
const extracting = new Map<number, Promise<{ dir: string; files: string[] }>>();
function comicPages(n: Cached) {
	const dir = join(cacheDir(n), 'x');
	const read = () => { const l: string[] = [], walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : mediaOf(e.name) === 'image' && l.push(join(d, e.name)); }; walk(dir); return { dir, files: l.sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1)) }; };
	if (existsSync(dir)) return Promise.resolve(read());
	let p = extracting.get(n.id);
	if (!p) {
		const tmp = dir + '.tmp'; rmSync(tmp, { recursive: true, force: true });
		p = extract(pathOf(n.id), tmp).then(() => { renameSync(tmp, dir); return read(); }).catch((e) => { rmSync(tmp, { recursive: true, force: true }); throw e; }).finally(() => extracting.delete(n.id));
		extracting.set(n.id, p);
	}
	return p;
}
export type Leaf = { id: number; name: string; size: number | null; w: number | null; h: number | null; v: number | null };
/** Pages of an artbook folder in order, including those in subfolders (chapters). */
export const leaves = (id: number, u: User) => all<Leaf>(`WITH RECURSIVE t(id, k) AS (SELECT :id, '' UNION ALL SELECT c.id, t.k || '/' || c.sort_key FROM node c JOIN t ON c.parent_id = t.id WHERE (c.is_folder OR c.media = 'image') AND ${visible('c')})
	SELECT n.id, n.name, n.size, n.width AS w, n.height AS h, n.mtime_ms AS v FROM t JOIN node n ON n.id = t.id WHERE NOT n.is_folder ORDER BY (n.sort_key LIKE 'cover.%') DESC, t.k`, { id, me: u.id });

/** Pages of a CBZ or PDF. */
export async function pageCount(n: Cached) {
	if (n.media === 'comic') return get<{ pages: number }>('SELECT pages FROM metadata WHERE node_id = ? AND pages > 0', n.id)?.pages ?? (await comicPages(n)).files.length;
	if (n.media === 'pdf') return get<{ pages: number }>('SELECT pages FROM metadata WHERE node_id = ? AND pages > 0', n.id)?.pages ?? (JSON.parse((await pdf('info', pathOf(n.id))).toString()) as { pages: number }).pages;
	return 0;
}
/** Image file for one page of a CBZ or PDF. */
export async function pageFile(n: Node, i: number): Promise<string> {
	if (!Number.isInteger(i) || i < 1) throw new Fail(404, 'Página não encontrada.');
	if (n.media === 'comic') { const f = (await comicPages(n)).files[i - 1]; if (!f) throw new Fail(404, 'Página não encontrada.'); return f; }
	if (n.media !== 'pdf') throw new Fail(404, 'Página não encontrada.');
	if (i > (await pageCount(n))) throw new Fail(404, 'Página não encontrada.');
	const file = join(cacheDir(n), `${i}.jpg`);
	if (!existsSync(file)) { mkdirSync(cacheDir(n), { recursive: true }); const tmp = join(cacheDir(n), `${i}.${process.hrtime.bigint()}.tmp.jpg`); await pdf('page', pathOf(n.id), String(i), '1800', tmp); renameSync(tmp, file); }
	return file;
}
const plainWeb = /\.(jpe?g|jfif|png|gif|webp|avif|bmp)$/i;
const light = (name: string, size: number) => plainWeb.test(name) && size < 6e6;
/** Address of the original for close zoom, when what the screen shows is a smaller copy. */
export const fullSize = (n: Pick<Node, 'id' | 'name' | 'size' | 'mtime_ms'>) => (plainWeb.test(n.name) && !light(n.name, n.size ?? 0) ? `/raw/${n.id}?v=${n.mtime_ms}` : undefined);
/** Version the browser can open: the original, or a smaller JPEG when it is heavy or in an unusual format. */
export async function forScreen(path: string, key: string) {
	if (light(path, statSync(path).size)) return path;
	const file = join(PAGES, 'tela', `${key}.jpg`);
	if (existsSync(file)) return file;
	mkdirSync(join(PAGES, 'tela'), { recursive: true });
	const tmp = `${file}.${process.hrtime.bigint()}.tmp`, save = (s: string | Buffer) => sharp(s, { failOn: 'none' }).autoOrient().resize(2600, 2600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toFile(tmp);
	try { await save(path); } catch (e) { const f = await frame(path, 0).catch(() => null); if (!f?.length) throw e; await save(f); }
	renameSync(tmp, file);
	return file;
}

/** Deletes cached thumbnails and pages that are no longer needed. */
export function pruneCache() {
	const alive = new Map(all<{ id: number; mtime_ms: number }>('SELECT id, mtime_ms FROM node').map((n) => [n.id, n.mtime_ms]));
	for (const f of readdirSync(THUMBS)) if (!alive.has(parseInt(f))) rmSync(join(THUMBS, f), { force: true });
	if (existsSync(VIDEOS)) for (const f of readdirSync(VIDEOS)) { const m = /^(\d+)-(\d+)/.exec(f); if (m && alive.get(+m[1]) !== +m[2]) rmSync(join(VIDEOS, f), { force: true }); }
	const old = Date.now() - 30 * 86_400_000;
	for (const base of [PAGES, join(PAGES, 'tela')]) if (existsSync(base)) for (const f of readdirSync(base)) {
		const m = /^(\d+)-(\d+)/.exec(f), p = join(base, f);
		if (m && (alive.get(+m[1]) !== +m[2] || statSync(p).mtimeMs < old)) rmSync(p, { recursive: true, force: true });
	}
}
export async function miniature(path: string, key: string) {
	const dir = join(PAGES, 'tela'), file = join(dir, `${key}-mini.webp`);
	if (existsSync(file)) return file;
	mkdirSync(dir, { recursive: true });
	const tmp = `${file}.${process.hrtime.bigint()}.tmp`;
	await sharp(path, { failOn: 'none' }).autoOrient().resize(260, 400, { fit: 'inside' }).webp({ quality: 75 }).toFile(tmp);
	renameSync(tmp, file);
	return file;
}
