import { existsSync, mkdirSync, renameSync, rmSync, statSync, statfsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { DAY, Fail, LIBRARY, MIN_FREE, TMP, TRASH } from './config.ts';
import { all, get, run, tx } from './db.ts';
import { extOf, plain } from '../text.ts';
import type { User } from './auth.ts';

export type Node = {
	id: number; parent_id: number | null; owner_id: number | null; name: string; sort_key: string; is_folder: number; is_private: number;
	private_to: number | null; private_by: number | null; media: string | null; size: number | null; mtime_ms: number | null; fskey: string | null;
	width: number | null; height: number | null; color: string | null; cover_node_id: number | null;
	missing_at: number | null; trashed_at: number | null; trashed_from: number | null; created_at: number; packed: number | null; seen_at: number | null;
};

/* Names */
export const sortKey = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\d+/g, (d) => d.padStart(12, '0'));
/** Order chosen by hand. No name starts with this character, so these items come before the ones sorted by name. */
const HAND = '\u0001';
export const keyFor = (n: Node, name: string) => (n.sort_key.startsWith(HAND) ? n.sort_key : sortKey(name));
/** Name that is safe on Linux, Windows and Samba. Empty when nothing is left. */
export function cleanName(raw: string) {
	let s = raw.normalize('NFC').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').replace(/[/\\:*?"<>|]/g, '_').trim().replace(/^\.+/, '').replace(/[. ]+$/, '').trim();
	const ext = extOf(s); let base = s.slice(0, s.length - ext.length);
	while (Buffer.byteLength(base + ext) > 240) base = Array.from(base).slice(0, -1).join('');
	return base + ext;
}
/** "a.jpg" becomes "a (2).jpg". In folders the dot is part of the name. */
export const numbered = (name: string, i: number, folder: boolean) => { const ext = folder ? '' : extOf(name); return `${name.slice(0, name.length - ext.length)} (${i})${ext}`; };
const kinds: Record<string, string> = {
	image: 'jpg jpeg jfif png gif webp avif bmp tif tiff heic heif', video: 'mp4 m4v webm mkv mov avi wmv mpg mpeg ts 3gp', audio: 'mp3 m4a flac ogg opus wav aac',
	book: 'epub mobi azw azw3 fb2 fbz', pdf: 'pdf', comic: 'cbz cbr cb7'
};
/** Formats ffmpeg may open. Without this, a playlist disguised as .mp4 could open files from other accounts. */
export const formats = 'mov,matroska,avi,asf,mpeg,mpegvideo,mpegts,image2,bmp_pipe';
const byExt = new Map(Object.entries(kinds).flatMap(([k, v]) => v.split(' ').map((e) => ['.' + e, k] as const)));
export const mediaOf = (name: string) => byExt.get(extname(name).toLowerCase()) ?? 'other';

/* Disk */
export const libraryReady = () => existsSync(join(LIBRARY, '.storage-root'));
export const needLibrary = () => { if (!libraryReady()) throw new Fail(503, 'O disco dos arquivos não está disponível. Nada foi alterado.'); };
export const freeBytes = (dir = LIBRARY) => { const s = statfsSync(dir); return s.bavail * s.bsize; };
export const roomFor = (bytes: number) => { if (freeBytes() - bytes < MIN_FREE) throw new Fail(507, 'Não há espaço livre suficiente no disco.'); };
export function statKey(path: string) {
	const s = statSync(path, { bigint: true });
	return { fskey: `${s.ino}:${s.birthtimeMs}`, size: Number(s.size), mtime_ms: Number(s.mtimeMs) };
}
/** On disk, a compacted photo is "a.jpg.compact.jxl". Everywhere else it is still "a.jpg". */
export const PACKED = '.compact.jxl';
export function pathOf(id: number) {
	const up = all<Pick<Node, 'id' | 'parent_id' | 'name' | 'owner_id' | 'packed'>>(`WITH RECURSIVE up(id, parent_id, name, owner_id, packed, d) AS (
		SELECT id, parent_id, name, owner_id, packed, 0 FROM node WHERE id = ? UNION ALL SELECT n.id, n.parent_id, n.name, n.owner_id, n.packed, d + 1 FROM node n JOIN up ON n.id = up.parent_id)
		SELECT id, parent_id, name, owner_id, packed FROM up ORDER BY d DESC`, id);
	if (!up.length) throw new Fail(404, 'Não encontrado.');
	const names = up.map((n) => (n.packed ? n.name + PACKED : n.name));
	return up[0].id === 1 ? join(LIBRARY, ...names) : join(trashDir(up[0].owner_id!, up[0].id), ...names);
}
const trashDir = (owner: number, id: number) => join(TRASH, get<{ name: string }>('SELECT name FROM user WHERE id = ?', owner)!.name, String(id));

/* Who sees what: every query that returns items uses this filter, with :me */
export const visible = (a: string) => `(${a}.private_to IS NULL OR ${a}.private_to = :me OR EXISTS (SELECT 1 FROM share WHERE folder_id = ${a}.private_by AND user_id = :me)) AND ${a}.trashed_at IS NULL AND ${a}.missing_at IS NULL`;
export function seen(id: number, u: User) {
	const n = Number.isSafeInteger(id) && id > 1 ? get<Node>(`SELECT * FROM node n WHERE id = :id AND ${visible('n')}`, { id, me: u.id }) : undefined;
	if (!n) throw new Fail(404, 'Não encontrado.');
	return n;
}
export function owned(id: number, u: User) {
	const n = seen(id, u);
	if (n.owner_id !== u.id) throw new Fail(403, 'Só o dono da pasta pode fazer isso.');
	return n;
}
/** Item the owner may change; excludes the account folder itself. */
function mutable(id: number, u: User) {
	const n = owned(id, u);
	if (n.parent_id === 1) throw new Fail(403, 'Esta pasta não pode ser alterada.');
	return n;
}
export const homeOf = (u: User) => get<Node>('SELECT * FROM node WHERE parent_id = 1 AND owner_id = ?', u.id)!;
/** Destination folder. Files never sit loose in the account folder. */
export function target(id: number, u: User, forFolder = false) {
	const n = owned(id, u);
	if (!n.is_folder || (n.parent_id === 1 && !forFolder)) throw new Fail(422, 'Escolha ou crie uma pasta para guardar.');
	return n;
}

/** Recomputes owner and privacy of the item and everything inside it. */
export const inherit = (id: number) => run(`WITH RECURSIVE t(id, o, p, b) AS (
	  SELECT n.id, h.o, CASE WHEN n.is_private THEN h.o ELSE pai.private_to END, CASE WHEN n.is_private THEN n.id ELSE pai.private_by END
	    FROM node n LEFT JOIN node pai ON pai.id = n.parent_id
	    JOIN (SELECT x.id, CASE WHEN x.parent_id = 1 THEN x.owner_id ELSE y.owner_id END AS o
	            FROM node x LEFT JOIN node y ON y.id = x.parent_id WHERE x.id = :id) h ON h.id = n.id
	   WHERE n.id = :id
	  UNION ALL
	  SELECT c.id, CASE WHEN t.id = 1 THEN c.owner_id ELSE t.o END, CASE WHEN c.is_private THEN t.o ELSE t.p END, CASE WHEN c.is_private THEN c.id ELSE t.b END
	    FROM node c JOIN t ON c.parent_id = t.id)
	UPDATE node SET owner_id = t.o, private_to = t.p, private_by = t.b FROM t WHERE node.id = t.id AND (node.owner_id IS NOT t.o OR node.private_to IS NOT t.p OR node.private_by IS NOT t.b)`, { id });

export function reindex(id: number) {
	const n = get<{ name: string; t: string }>(`SELECT n.name, concat_ws(' ', m.title, m.title_tr, m.creators, m.artist, m.handle, m.series, m.event, (SELECT group_concat(tag, ' ') FROM node_tag WHERE node_id = n.id)) AS t
		FROM node n LEFT JOIN metadata m ON m.node_id = n.id WHERE n.id = ?`, id)!;
	run('UPDATE node SET search_text = ? WHERE id = ?', plain(`${n.name} ${n.t}`), id);
}
export const enqueue = (kind: 'process' | 'extract' | 'convert', nodeId: number, keep = false) =>
	run(`INSERT INTO job (kind, node_id, keep) VALUES (?, ?, ?)
		ON CONFLICT (kind, node_id) DO UPDATE SET status = 'pending', attempts = 0, run_after = 0, error = NULL, keep = excluded.keep WHERE status <> 'running'`, kind, nodeId, keep ? 1 : 0);

/** Records in the database something already on disk. */
export function register(parentId: number, name: string, folder: boolean, key: ReturnType<typeof statKey>, media: string | null = folder ? null : mediaOf(name)) {
	const id = Number(run(`INSERT INTO node (parent_id, name, sort_key, search_text, is_folder, media, size, mtime_ms, fskey, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		parentId, name, sortKey(name), plain(name), folder ? 1 : 0, media, folder ? null : key.size, key.mtime_ms, key.fskey, Date.now()).lastInsertRowid);
	inherit(id);
	if (!folder && media !== 'other' && media !== 'audio') enqueue('process', id);
	return id;
}

/** Free name in the folder: "a.jpg", "a (2).jpg"… Never overwrites. */
export function freeName(parentId: number, name: string, folder: boolean) {
	const dir = pathOf(parentId);
	for (let i = 1; ; i++) {
		const s = i === 1 ? name : numbered(name, i, folder);
		if (existsSync(join(dir, s))) continue;
		const n = get<Node>('SELECT * FROM node WHERE parent_id = ? AND name = ?', parentId, s);
		if (n && !n.missing_at) continue;
		if (n) run('DELETE FROM node WHERE id = ?', n.id);   // gone from disk, and its name is about to be used
		return s;
	}
}

/* Operations. The disk changes last inside the transaction: if it fails, the database rolls back.
   That is why each transaction moves a single item: with several, a rollback would leave the ones already moved lost on disk */
export function createFolder(parentId: number, rawName: string, isPrivate: boolean, u: User) {
	needLibrary();
	const name = cleanName(rawName); if (!name) throw new Fail(422, 'Dê um nome à pasta.');
	target(parentId, u, true);
	return tx(() => {
		const twin = all<{ name: string }>('SELECT name FROM node WHERE parent_id = ? AND missing_at IS NULL', parentId).some((n) => plain(n.name) === plain(name));
		if (twin || freeName(parentId, name, true) !== name) throw new Fail(409, 'Já existe algo com esse nome aqui.');
		const dir = join(pathOf(parentId), name); mkdirSync(dir);
		const id = register(parentId, name, true, statKey(dir));
		if (isPrivate) { run('UPDATE node SET is_private = 1 WHERE id = ?', id); inherit(id); }
		return id;
	});
}
export function move(ids: number[], destId: number, u: User) {
	needLibrary();
	const from: { id: number; parent: number }[] = [], news = new Set<string>();
	for (const id of ids) target(destId, u, !!mutable(id, u).is_folder);   // rejects the whole request before touching the disk
	for (const id of ids) tx(() => {
		const n = mutable(id, u), before = audience(n); target(destId, u, !!n.is_folder);
		if (n.parent_id === destId) return;
		if (get(`WITH RECURSIVE up(id) AS (SELECT :d UNION ALL SELECT n.parent_id FROM node n JOIN up ON n.id = up.id WHERE n.parent_id IS NOT NULL) SELECT 1 FROM up WHERE id = :id`, { d: destId, id })) throw new Fail(422, 'Uma pasta não pode ir para dentro dela mesma.');
		const old = pathOf(id), name = freeName(destId, n.name, !!n.is_folder);
		run('UPDATE node SET parent_id = ?, name = ?, sort_key = ? WHERE id = ?', destId, name, sortKey(name), id);
		inherit(id); if (name !== n.name) reindex(id);
		const after = audience(get<Node>('SELECT * FROM node WHERE id = ?', id)!);
		if (before) if (!after) news.add('todas as contas'); else for (const x of after) if (!before.includes(x)) news.add(x);
		markVolumes(destId);
		renameSync(old, pathOf(id)); from.push({ id, parent: n.parent_id! });
	});
	return { from, opened: news.has('todas as contas') ? ['todas as contas'] : [...news] };   // who can now see it
}
/** Inside a series, a subfolder with only images is a volume and opens in the reader. from = where something changed, up to three levels below the series. */
export const markVolumes = (from: number) => run(`WITH RECURSIVE up(id, parent_id, media, d) AS (SELECT id, parent_id, media, 0 FROM node WHERE id = :from
		UNION ALL SELECT n.id, n.parent_id, n.media, d + 1 FROM node n JOIN up ON n.id = up.parent_id WHERE d < 2)
	UPDATE node SET media = 'gallery' WHERE parent_id IN (SELECT id FROM up WHERE media IN ('manga', 'novel')) AND is_folder AND media IS NULL
		AND NOT EXISTS (SELECT 1 FROM node c WHERE c.parent_id = node.id AND c.media IN ('book', 'comic', 'pdf'))
		AND EXISTS (SELECT 1 FROM node c WHERE c.media = 'image' AND (c.parent_id = node.id OR c.parent_id IN (SELECT s.id FROM node s WHERE s.parent_id = node.id AND s.is_folder)))`, { from });
export function setType(id: number, type: string, u: User) {
	if (!mutable(id, u).is_folder || !['', 'gallery', 'manga', 'novel'].includes(type)) throw new Fail(422, 'Tipo de pasta inválido.');
	run('UPDATE node SET media = ? WHERE id = ?', type || null, id); markVolumes(id);
}
/** Puts the contents of a folder in this order. What is not listed comes after, by name. Empty = everything by name again. */
export function setOrder(id: number, ids: number[], u: User) {
	if (!mutable(id, u).is_folder) throw new Fail(422, 'Só pastas podem ser ordenadas.');
	tx(() => {
		const inside = new Map(all<{ id: number; name: string }>('SELECT id, name FROM node WHERE parent_id = ?', id).map((c) => [c.id, c.name]));
		if (ids.some((i) => !inside.has(i))) throw new Fail(409, 'A pasta mudou enquanto você ordenava. Abra a ordenação de novo.');
		for (const [c, name] of inside) run('UPDATE node SET sort_key = ? WHERE id = ?', sortKey(name), c);
		[...new Set(ids)].forEach((c, i) => run('UPDATE node SET sort_key = ? WHERE id = ?', HAND + String(i).padStart(6, '0'), c));
	});
}
export function rename(id: number, rawName: string, u: User) {
	needLibrary();
	return tx(() => {
		const n = mutable(id, u); let name = cleanName(rawName);
		if (!name) throw new Fail(422, 'O nome não pode ficar vazio.');
		if (!n.is_folder && extname(name).toLowerCase() !== extname(n.name).toLowerCase()) name += extname(n.name);
		if (name === n.name) return;
		const old = pathOf(id);
		const dest = join(pathOf(n.parent_id!), name);   // "a.jpg" to "A.jpg" may be the same file
		if (!(existsSync(dest) && statKey(dest).fskey === statKey(old).fskey) && freeName(n.parent_id!, name, !!n.is_folder) !== name) throw new Fail(409, 'Já existe algo com esse nome aqui.');
		run('UPDATE node SET name = ?, sort_key = ? WHERE id = ?', name, keyFor(n, name), id);
		// a title equal to the old name would hide the new name on screen
		run('UPDATE metadata SET title = NULL WHERE node_id = ? AND title = ?', id, n.is_folder ? n.name : n.name.slice(0, n.name.length - extOf(n.name).length));
		reindex(id); renameSync(old, pathOf(id));
	});
}
/** Accounts invited to see the item, by name. null = every account sees it. */
export const audience = (n: Pick<Node, 'private_to' | 'private_by'>) => (n.private_to === null ? null : all<{ name: string }>('SELECT u.name FROM share s JOIN user u ON u.id = s.user_id WHERE s.folder_id = ? ORDER BY u.name', n.private_by).map((g) => g.name));
/** guests: accounts that also see the private folder. View only: changing it stays with the owner. No guests, nobody else. */
export function setPrivate(id: number, value: boolean, u: User, guests: string[] = []) {
	const n = mutable(id, u);
	if (!n.is_folder) throw new Fail(422, 'Só pastas podem ser privadas.');
	tx(() => {
		run('UPDATE node SET is_private = ? WHERE id = ?', value ? 1 : 0, id); inherit(id);
		run('DELETE FROM share WHERE folder_id = ?', id);   // opening it to everyone clears this too: making it private again does not bring old guests back
		if (value) for (const g of new Set(guests)) if (!run('INSERT INTO share SELECT ?, id FROM user WHERE name = ? AND id <> ? AND disabled_at IS NULL', id, g, u.id).changes) throw new Fail(422, `Não existe a conta ${g}.`);
	});
}
const subtree = `WITH RECURSIVE s(id) AS (SELECT :id UNION ALL SELECT n.id FROM node n JOIN s ON n.parent_id = s.id)`;
export function trash(ids: number[], u: User) {
	needLibrary();
	ids = [...new Set(ids)]; for (const id of ids) mutable(id, u);   // rejects the whole request before touching the disk
	for (const id of ids) tx(() => {
		const n = mutable(id, u), old = pathOf(id), dir = trashDir(u.id, id);
		mkdirSync(dir, { recursive: true });
		run('UPDATE node SET parent_id = NULL, trashed_from = ? WHERE id = ?', n.parent_id, id);
		run(`${subtree} UPDATE node SET trashed_at = :now, private_to = :me, private_by = NULL WHERE id IN (SELECT id FROM s)`, { id, now: Date.now(), me: u.id });
		renameSync(old, pathOf(id));
	});
}
const trashed = (id: number, u: User) => {
	const n = get<Node>('SELECT * FROM node WHERE id = ? AND parent_id IS NULL AND trashed_at IS NOT NULL AND owner_id = ?', id, u.id);
	if (!n) throw new Fail(404, 'Não encontrado.');
	return n;
};
export function restore(id: number, u: User, destId?: number) {
	needLibrary();
	return tx(() => {
		const n = trashed(id, u), to = destId ?? n.trashed_from;
		const alive = to !== null && get(`SELECT 1 FROM node WHERE id = ? AND trashed_at IS NULL AND missing_at IS NULL AND owner_id = ?`, to, u.id);
		if (!alive) throw new Fail(409, 'A pasta de onde isto saiu não existe mais. Escolha outra.');
		target(to!, u, !!n.is_folder);
		const old = pathOf(id), name = freeName(to!, n.name, !!n.is_folder);
		run(`${subtree} UPDATE node SET trashed_at = NULL WHERE id IN (SELECT id FROM s)`, { id });
		run('UPDATE node SET parent_id = ?, trashed_from = NULL, name = ?, sort_key = ? WHERE id = ?', to, name, to === n.trashed_from ? keyFor(n, name) : sortKey(name), id);
		inherit(id); if (name !== n.name) reindex(id);
		renameSync(old, pathOf(id)); rmSync(trashDir(u.id, id), { recursive: true, force: true });
		return to!;
	});
}
export function purge(id: number, u: User) { needLibrary(); trashed(id, u); destroy(id, u.id); }
function destroy(id: number, owner: number) {
	rmSync(trashDir(owner, id), { recursive: true, force: true });
	run('DELETE FROM node WHERE id = ?', id);
}
export function emptyOld() {
	const old = Date.now() - 30 * DAY;
	for (const n of all<Node>('SELECT * FROM node WHERE parent_id IS NULL AND trashed_at < ?', old)) destroy(n.id, n.owner_id!);
	run('DELETE FROM node WHERE missing_at < ?', old);
	for (const r of all<{ id: string }>('SELECT id FROM upload WHERE created_at < ?', Date.now() - 7 * DAY)) { rmSync(join(TMP, r.id), { force: true }); run('DELETE FROM upload WHERE id = ?', r.id); }
}
