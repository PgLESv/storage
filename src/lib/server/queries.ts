import { Fail } from './config.ts';
import { all, get, run, tx } from './db.ts';
import { audience, homeOf, owned, seen, visible, type Node } from './nodes.ts';
import { extOf, isArchive, missing, parseNames, people, plain, size, volumeOf } from '../text.ts';
import { lightText, saveMeta } from './media.ts';
import type { User } from './auth.ts';
import type { Base, Card, Folder, Meta } from '../types.ts';

type Row = Node & { title: string | null; title_tr: string | null; creators: string | null; pages: number | null; rtl: number | null; locator: string | null; percent: number | null; items: number; cover: number | null; cw: number | null; ch: number | null; series_index: number | null; cc: string | null; cv: number | null; owner: string; guests: string | null };
// A folder cover may only come from an image with the same privacy: covers never leak private content
const cardSql = (where: string, tail = '') => `WITH r AS (
	SELECT n.*, m.title, m.title_tr, m.creators, m.series_index, m.pages, m.rtl, p.locator, p.percent, u.name AS owner,
		CASE WHEN n.owner_id = :me THEN (SELECT group_concat(g.name, ' ' ORDER BY g.name) FROM share s JOIN user g ON g.id = s.user_id WHERE s.folder_id = n.private_by) END AS guests,
		CASE WHEN n.media = 'gallery' THEN (WITH RECURSIVE t(id) AS (SELECT n.id UNION ALL SELECT f.id FROM node f JOIN t ON f.parent_id = t.id WHERE f.is_folder AND ${visible('f')})
				SELECT count(*) FROM t JOIN node c ON c.parent_id = t.id WHERE c.media = 'image' AND ${visible('c')})
			WHEN n.media IN ('manga', 'novel') THEN (SELECT count(*) FROM node c WHERE c.parent_id = n.id AND c.media IN ('book', 'comic', 'pdf', 'gallery') AND ${visible('c')})
			WHEN n.is_folder THEN (SELECT count(*) FROM node c WHERE c.parent_id = n.id AND ${visible('c')}) ELSE 0 END AS items,
		CASE WHEN n.is_folder THEN coalesce(
			(SELECT c.id FROM node c WHERE c.id = n.cover_node_id AND c.width > 0 AND c.private_by IS n.private_by AND ${visible('c')}),
			(SELECT c.id FROM node c WHERE c.parent_id = n.id AND c.media = 'image' AND c.sort_key LIKE 'cover.%' AND c.width > 0 AND ${visible('c')} LIMIT 1),
			(SELECT c.id FROM node c WHERE c.parent_id = n.id AND c.media = 'image' AND c.width > 0 AND ${visible('c')} ORDER BY c.sort_key LIMIT 1),
			(SELECT c.id FROM node c WHERE n.media IN ('manga', 'novel') AND c.parent_id = n.id AND c.media IN ('book', 'comic', 'pdf') AND c.width > 0 AND c.private_by IS n.private_by AND ${visible('c')} ORDER BY c.sort_key LIMIT 1),
			-- shortcut: covers of chaptered artbooks and series look only one level down; use recursion if deeper works show up
			(SELECT c.id FROM node s JOIN node c ON c.parent_id = s.id WHERE n.media IN ('gallery', 'manga', 'novel') AND s.parent_id = n.id AND s.is_folder AND c.media = 'image' AND c.width > 0 AND c.private_by IS n.private_by AND ${visible('c')} ORDER BY s.sort_key, c.sort_key LIMIT 1))
		WHEN n.width > 0 THEN n.id END AS cover
	FROM node n LEFT JOIN metadata m ON m.node_id = n.id LEFT JOIN progress p ON p.node_id = n.id AND p.user_id = :me JOIN user u ON u.id = n.owner_id
	WHERE ${where} AND ${visible('n')} ${tail})
	SELECT r.*, c.width AS cw, c.height AS ch, c.color AS cc, c.mtime_ms AS cv FROM r LEFT JOIN node c ON c.id = r.cover`;

/** Counts as read from here on: the last pages of a book tend to be ads. */
const READ = 0.97;
export function card(r: Row): Card {
	const ext = r.is_folder ? '' : extOf(r.name).slice(1).toUpperCase(), obra = r.media === 'gallery' || r.media === 'comic' || (r.media === 'pdf' && !!r.cover && (r.pages ?? 0) >= 24);
	const series = r.media === 'manga' || r.media === 'novel', kind = series ? 'serie' : r.media === 'book' ? 'livro' : obra ? 'obra' : r.is_folder ? (r.cover ? 'album' : 'pasta') : (r.media === 'image' || r.media === 'video') && r.cover ? 'foto' : 'arquivo';
	const pages = r.media === 'gallery' ? r.items : r.pages, count = r.items === 1 ? '1 item' : `${r.items} itens`;
	const info = series ? `${r.items} ${r.items === 1 ? 'volume' : 'volumes'}` : (kind === 'livro' || kind === 'obra') && (r.percent ?? 0) >= READ ? 'Lido' : kind === 'livro' ? (r.percent ? `Leu ${Math.max(1, Math.round(r.percent * 100))}%` : `${ext}, ${size(r.size ?? 0)}`)
		: kind === 'obra' ? (r.locator ? `Página ${r.locator} de ${pages}` : `${pages} ${pages === 1 ? 'página' : 'páginas'}`) : r.is_folder ? count : [ext, size(r.size ?? 0)].filter(Boolean).join(', ');
	// real cover proportions; sizes vary little between works to keep the shelf balanced
	const ratio = r.cw && r.ch ? r.cw / r.ch : 0.7, tall = kind === 'livro' ? 205 : 257, l = ratio > 1 ? 290 : Math.round(tall * ratio), a = ratio > 1 ? Math.round(290 / ratio) : tall;
	return {
		id: r.id, kind, name: r.name, title: r.title || (r.is_folder ? r.name : r.name.slice(0, r.name.length - (ext ? ext.length + 1 : 0))), titleTr: r.title_tr ?? '', author: r.creators ?? '', info, owner: r.owner, ownerId: r.owner_id!,
		isFolder: !!r.is_folder, isPrivate: !!r.is_private, hidden: r.private_to !== null, guests: r.guests?.split(' ') ?? [], media: r.media, cover: r.cover ? `/thumb/${r.cover}?v=${r.cv}` : '', l, a, color: r.cc ?? '#f3f4f4', light: r.cc ? lightText(r.cc) : false,
		href: kind === 'livro' ? `/livro/${r.id}` : r.is_folder || r.media === 'comic' || r.media === 'pdf' ? `/pasta/${r.id}` : `/ver/${r.id}`, archive: isArchive(r.name),
		num: r.is_folder && !r.media ? null : (r.series_index ?? volumeOf(r.name)), percent: r.percent ?? 0
	};
}
export function cards(where: string, p: Record<string, string | number | null>, u: User, tail = '') { return all<Row>(cardSql(where, tail), { ...p, me: u.id }).map(card); }

// what was ordered by hand comes first (see HAND in nodes.ts); then folders and files, by name
const order = 'ORDER BY CASE WHEN n.sort_key < char(2) THEN 2 ELSE n.is_folder END DESC, n.sort_key';
export const PAGE = 200;
/** Everything in a folder, in the order it is shown, for the ordering window. In an artbook, only what makes up its pages. */
export function toOrder(id: number, u: User) {
	const pages = owned(id, u).media === 'gallery';
	return all<{ id: number; name: string; folder: number; date: number; thumb: string | null }>(`SELECT n.id, n.name, n.is_folder AS folder, coalesce(n.mtime_ms, n.created_at) AS date, CASE WHEN n.width > 0 THEN '/thumb/' || n.id || '?v=' || n.mtime_ms END AS thumb
		FROM node n WHERE n.parent_id = :id AND ${visible('n')} ${pages ? "AND (n.is_folder OR n.media = 'image') ORDER BY (n.sort_key LIKE 'cover.%') DESC, n.sort_key" : order} LIMIT 5000`, { id, me: u.id });
}
/** Contents of a folder. Files and subfolders in natural name order, unless the owner chose another. */
export const children = (id: number, u: User, limit = PAGE, offset = 0) => cards('n.parent_id = :id', { id }, u, `${order} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`);

/** Shelves on the home page. */
export function shelves(u: User, mine: boolean) {
	const top = 'n.parent_id IN (SELECT id FROM node WHERE parent_id = 1)';
	// a shared folder inside one the user cannot see is also a shelf: there would be no other way to reach it
	const inner = `EXISTS (SELECT 1 FROM share s WHERE s.folder_id = n.id AND s.user_id = :me) AND NOT EXISTS (SELECT 1 FROM node f WHERE f.id = n.parent_id AND ${visible('f')})`;
	const tops = cards(mine ? `${top} AND n.is_folder AND n.owner_id = :me` : `(${top} OR ${inner}) AND n.is_folder AND n.owner_id <> :me`, {}, u, 'ORDER BY n.sort_key');
	return tops.map((t) => ({ ...t, items: children(t.id, u, 24), total: count(t.id, u) }));
}
export const count = (id: number, u: User) => get<{ n: number }>(`SELECT count(*) AS n FROM node n WHERE parent_id = :id AND ${visible('n')}`, { id, me: u.id })!.n;

/** Folders from the top down to the item, without the account folder. */
export function trail(id: number, u: User) {
	// the + keeps SQLite from walking every file through the parent_id index: only the few rows in up matter
	return all<{ id: number; name: string; title: string | null; media: string | null; is_private: number; owner_id: number }>(`WITH RECURSIVE up(id, parent_id, d) AS (SELECT id, parent_id, 0 FROM node WHERE id = :id UNION ALL SELECT n.id, n.parent_id, d + 1 FROM node n JOIN up ON n.id = up.parent_id)
		SELECT n.id, n.name, m.title, n.media, n.is_private, n.owner_id FROM up JOIN node n ON n.id = up.id LEFT JOIN metadata m ON m.node_id = n.id WHERE +n.parent_id > 1 AND ${visible('n')} ORDER BY d DESC`, { id, me: u.id });
}
/** Proper names that apply to the item: its own and those of the folders around it. The nearest wins. */
export function namesFor(id: number, u: User) {
	const near = trail(id, u).map((t) => parseNames(get<{ names: string | null }>('SELECT names FROM metadata WHERE node_id = ?', t.id)?.names ?? ''));
	return new Map(near.flat());
}
/** The user's folders, to pick a destination. */
export function folders(u: User): Folder[] {
	return all<{ id: number; path: string; private_to: number | null; private_by: number | null }>(`WITH RECURSIVE t(id, path, k, private_to, private_by) AS (
		SELECT id, name, sort_key, private_to, private_by FROM node n WHERE parent_id = :home AND is_folder AND ${visible('n')} UNION ALL
		SELECT n.id, t.path || ' / ' || n.name, t.k || char(1) || n.sort_key, n.private_to, n.private_by FROM node n JOIN t ON n.parent_id = t.id WHERE n.is_folder AND ${visible('n')})
		SELECT id, path, private_to, private_by FROM t ORDER BY k`, { home: homeOf(u).id, me: u.id }).map((f) => ({ id: f.id, path: f.path, hidden: f.private_to !== null, guests: audience(f) ?? [] }));
}
type MetaRow = Record<'title' | 'title_tr' | 'creators' | 'artist' | 'handle' | 'link' | 'event' | 'status' | 'series' | 'language' | 'publisher' | 'published' | 'description' | 'names', string | null> & Record<'series_index' | 'volumes' | 'rtl', number | null>;
function metaOf(id: number): Meta {
	const m = get<MetaRow>('SELECT * FROM metadata WHERE node_id = ?', id), tags = all<{ tag: string }>('SELECT tag FROM node_tag WHERE node_id = ? ORDER BY tag', id).map((t) => t.tag);
	return { title: m?.title ?? '', titleTr: m?.title_tr ?? '', author: m?.creators ?? '', artist: m?.artist ?? '', handle: m?.handle ?? '', link: m?.link ?? '', event: m?.event ?? '', status: m?.status ?? '', volumes: m?.volumes ?? null,
		series: m?.series ?? '', seriesIndex: m?.series_index ?? null, language: m?.language ?? '', publisher: m?.publisher ?? '', published: m?.published ?? '', description: m?.description ?? '', rtl: !!m?.rtl, names: m?.names ?? '', tags };
}
/** Saves only what was sent and changed, and marks it as edited: automatic reading keeps filling in the rest. */
export function editMeta(id: number, m: Partial<Meta>, u: User, addTags = false) {
	owned(id, u);
	const s = (v: unknown, max = 500) => (v === undefined ? undefined : String(v ?? '').trim().slice(0, max)), num = (v: unknown) => (v === undefined ? undefined : v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
	let link = s(m.link, 2000), handle = s(m.handle, 100)?.replace(/\s+/g, ''); const volumes = num(m.volumes);
	if (link) { if (!/^[a-z][a-z\d+.-]*:/i.test(link)) link = `https://${link}`; if (!/^https?:\/\//i.test(link) || !URL.canParse(link)) throw new Fail(422, 'O link precisa ser um endereço da internet, como https://x.com/…'); }
	if (handle && !handle.startsWith('@')) handle = `@${handle}`;
	if (m.status && !['andamento', 'completa', 'pausada', 'cancelada'].includes(m.status)) throw new Fail(422, 'Situação inválida.');
	if (volumes && (volumes < 1 || volumes > 5000 || !Number.isInteger(volumes))) throw new Fail(422, 'O total de volumes precisa ser um número inteiro.');
	const now = metaOf(id), old: Record<string, unknown> = { ...now, title_tr: now.titleTr, creators: now.author, series_index: now.seriesIndex, rtl: now.rtl ? 1 : 0 };
	const next = { title: s(m.title), title_tr: s(m.titleTr), creators: s(m.author), artist: s(m.artist), handle, link, event: s(m.event), status: s(m.status), volumes, series: s(m.series), series_index: num(m.seriesIndex), language: s(m.language, 20), publisher: s(m.publisher), published: s(m.published, 40),
		description: s(m.description, 5000), rtl: m.rtl === undefined ? undefined : m.rtl ? 1 : 0, names: s(m.names, 8000) };
	tx(() => {
		if (Array.isArray(m.tags)) setTags(id, [...(addTags ? now.tags : []), ...m.tags.map(String)]);
		saveMeta(id, Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && v !== old[k])), true);
	});
}
/** The volumes in order, what is missing and where to continue. Everything else in the folder goes in others. */
export function volumes(id: number, total: number | null, u: User) {
	const items = cards('n.parent_id = :id', { id }, u, 'ORDER BY n.sort_key LIMIT 5000'), isVolume = (c: Card) => ['book', 'comic', 'pdf', 'gallery'].includes(c.media ?? '');
	const list = items.filter(isVolume).sort((a, b) => (a.num ?? Infinity) - (b.num ?? Infinity) || 0);
	const last = get<{ id: number }>('SELECT p.node_id AS id FROM progress p JOIN node n ON n.id = p.node_id WHERE n.parent_id = ? AND p.user_id = ? ORDER BY p.updated_at DESC LIMIT 1', id, u.id), at = list.findIndex((c) => c.id === last?.id);
	const next = at < 0 ? list[0] : list[at].percent < READ ? list[at] : (list.slice(at + 1).find((c) => c.percent < READ) ?? list.find((c) => c.percent < READ));
	return {
		list: list.map((c) => (c.num === null ? c : { ...c, title: `Volume ${c.num.toLocaleString('pt-BR')}`, titleTr: c.titleTr || c.title, author: '' })), others: items.filter((c) => !isVolume(c)),
		read: list.filter((c) => c.percent >= READ).length, missing: missing(list.flatMap((c) => (c.num === null ? [] : [c.num])), total),
		next: next && { href: next.kind === 'livro' ? next.href : `/ler/${next.id}`, label: `${at < 0 ? 'Começar' : 'Continuar'} ${next.num === null ? `por “${next.title}”` : `${at < 0 ? 'pelo' : 'no'} volume ${next.num.toLocaleString('pt-BR')}`}` }
	};
}
/** Everything by one person, by name or handle. A volume whose series is already listed is not repeated. */
export function byArtist(who: string, u: User) {
	const k = plain(who).trim(); if (!k) return { works: [], handles: [] as string[], total: 0 };
	const rows = all<{ id: number; parent_id: number; creators: string | null; artist: string | null; handle: string | null }>(`SELECT n.id, n.parent_id, m.creators, m.artist, m.handle FROM node n JOIN metadata m ON m.node_id = n.id WHERE n.parent_id > 1 AND instr(n.search_text, :k) > 0 AND ${visible('n')}`, { k, me: u.id })
		.filter((r) => [...people(r.creators ?? ''), ...people(r.artist ?? ''), r.handle ?? ''].some((p) => plain(p) === k));
	const found = new Set(rows.map((r) => r.id)), top = rows.filter((r) => !found.has(r.parent_id)).map((r) => r.id);
	return { works: cards('n.id IN (SELECT value FROM json_each(:ids))', { ids: JSON.stringify(top) }, u, 'ORDER BY n.is_folder DESC, n.sort_key LIMIT 300'), handles: [...new Set(rows.map((r) => r.handle ?? '').filter((h) => h && plain(h) !== k))].slice(0, 5), total: top.length };
}
export function detail(id: number, u: User) {
	const n = seen(id, u);
	if (n.parent_id === 1) throw new Fail(404, 'Não encontrado.');
	const [c] = cards('n.id = :id', { id }, u);
	const p = get<{ locator: string; percent: number }>('SELECT locator, percent FROM progress WHERE node_id = ? AND user_id = ?', id, u.id);
	const up = trail(id, u), source = up.find((x) => x.is_private), over = up.findLast((x) => x.id !== id && x.media);
	const base: Base | null = over ? { id: over.id, title: over.title || over.name, media: over.media!, meta: metaOf(over.id) } : null;
	return {
		node: { ...c, mine: n.owner_id === u.id, mtime: n.mtime_ms, privateFrom: source && source.id !== id ? source.name : '' },
		meta: metaOf(id), base,
		progress: p ? { locator: p.locator, percent: p.percent } : null, trail: up.map((x) => ({ id: x.id, name: x.title || x.name }))
	};
}
export function setTags(id: number, tags: string[]) {
	run('DELETE FROM node_tag WHERE node_id = ?', id);
	for (const t of new Set(tags.map((x) => x.trim().toLowerCase().slice(0, 60)).filter(Boolean).slice(0, 50))) run('INSERT INTO node_tag VALUES (?, ?)', id, t);
}

/** Substring search, ignoring accents. Artbook pages are not listed one by one. */
export function search(q: string, u: User) {
	const terms = plain(q).split(/\s+/).filter(Boolean).slice(0, 8);
	if (!terms.length) return [];
	const p: Record<string, string> = {}; terms.forEach((t, i) => (p[`t${i}`] = t));
	// find the items first; covers and counts are computed later, only for those that will be shown
	const hits = all<{ id: number }>(`WITH RECURSIVE g(id) AS (SELECT id FROM node WHERE media = 'gallery' UNION SELECT f.id FROM node f JOIN g ON f.parent_id = g.id WHERE f.is_folder)
		SELECT n.id FROM node n WHERE n.parent_id > 1 AND ${terms.map((_, i) => `instr(n.search_text, :t${i}) > 0`).join(' AND ')} AND NOT (n.media IS 'image' AND n.parent_id IN (SELECT id FROM g)) AND ${visible('n')}
		ORDER BY n.is_folder DESC, n.sort_key LIMIT 201`, { ...p, me: u.id });
	const found = cards('n.id IN (SELECT value FROM json_each(:ids))', { ids: JSON.stringify(hits.map((h) => h.id)) }, u, 'ORDER BY n.is_folder DESC, n.sort_key');
	return found.map((c) => { const t = trail(c.id, u).slice(0, -1); return { ...c, place: t.map((x) => x.name).join(' / '), parentHref: t.length ? `/pasta/${t.at(-1)!.id}` : '/', tags: all<{ tag: string }>('SELECT tag FROM node_tag WHERE node_id = ?', c.id).map((x) => x.tag).filter((x) => terms.some((q) => plain(x).includes(q))) }; });
}
export const knownTags = (u: User) => all<{ tag: string }>(`SELECT t.tag FROM node_tag t JOIN node n ON n.id = t.node_id WHERE ${visible('n')} GROUP BY t.tag ORDER BY count(*) DESC, t.tag LIMIT 30`, { me: u.id }).map((t) => t.tag);

export const trashList = (u: User) => all<{ id: number; name: string; is_folder: number; trashed_at: number; trashed_from: number | null; origin: string | null; alive: number }>(`SELECT n.id, n.name, n.is_folder, n.trashed_at, n.trashed_from, f.name AS origin,
	(f.id IS NOT NULL AND f.trashed_at IS NULL AND f.missing_at IS NULL) AS alive FROM node n LEFT JOIN node f ON f.id = n.trashed_from WHERE n.parent_id IS NULL AND n.trashed_at IS NOT NULL AND n.owner_id = ? ORDER BY n.trashed_at DESC`, u.id);

export function saveProgress(id: number, locator: string, percent: number, u: User) {
	seen(id, u);
	if (!locator || locator.length > 2000 || !(percent >= 0 && percent <= 1)) throw new Fail(422, 'Posição inválida.');
	run(`INSERT INTO progress VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET locator = excluded.locator, percent = excluded.percent, updated_at = excluded.updated_at`, u.id, id, locator, percent, Date.now());
}
export function setCover(id: number, coverId: number, u: User) {
	owned(id, u); const c = seen(coverId, u);
	if (c.is_folder || !c.width || !trail(coverId, u).some((t) => t.id === id)) throw new Fail(422, 'A capa precisa ser de um item desta pasta.');
	run('UPDATE node SET cover_node_id = ? WHERE id = ?', coverId, id);
}
