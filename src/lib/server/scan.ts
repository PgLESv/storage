import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LIBRARY } from './config.ts';
import { all, get, run, tx } from './db.ts';
import { cleanName, enqueue, inherit, libraryReady, pathOf, register, reindex, sortKey, statKey, type Node } from './nodes.ts';

export const report = { at: 0, running: false, ready: true, added: 0, missing: 0, notes: [] as string[] };
const pause = () => new Promise<void>((r) => setImmediate(r));

/**
 * Reconciles the database with the disk. Each folder is read and saved in one go, without yielding,
 * so nothing the site moves during a scan is left half done.
 */
export async function scan() {
	if (report.running) return;
	report.ready = libraryReady();
	if (!report.ready) return;
	Object.assign(report, { running: true, added: 0, missing: 0, notes: [] });
	try {
		const homes = all<Node>('SELECT * FROM node WHERE parent_id = 1');
		for (const e of readdirSync(LIBRARY, { withFileTypes: true })) if (!e.name.startsWith('.') && !homes.some((h) => h.name === e.name)) report.notes.push(`${e.name}: não pertence a nenhuma conta`);
		const queue: number[] = [];
		for (const h of homes) {
			if (existsSync(pathOf(h.id))) { run('UPDATE node SET missing_at = NULL WHERE id = ?', h.id); queue.push(h.id); }
			else { report.notes.push(`${h.name}: a pasta da conta sumiu do disco`); vanish(h.id); }
		}
		while (queue.length) { queue.push(...folder(queue.pop()!)); await pause(); }
		inherit(1);
		report.at = Date.now();
	} finally { report.running = false; }
}
const vanish = (id: number) => { report.missing += Number(run(`WITH RECURSIVE s(id) AS (SELECT :id UNION ALL SELECT n.id FROM node n JOIN s ON n.parent_id = s.id)
	UPDATE node SET missing_at = :now WHERE id IN (SELECT id FROM s) AND missing_at IS NULL`, { id, now: Date.now() }).changes); };

function folder(id: number): number[] {
	const me = get<Node>('SELECT * FROM node WHERE id = ? AND trashed_at IS NULL', id);
	if (!me) return [];
	const dir = pathOf(id), home = me.parent_id === 1, account = dir.slice(LIBRARY.length + 1).split(/[\\/]/)[0];
	// An unreadable folder is not an empty one: without this check, a disk error would look like "everything was deleted"
	let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch (e) { if (existsSync(dir)) report.notes.push(`uma pasta da conta ${account} não pôde ser lida (${(e as NodeJS.ErrnoException).code})`); return []; }
	return tx(() => {
		const known = new Map(all<Node>('SELECT * FROM node WHERE parent_id = ?', id).map((n) => [n.name, n]));
		const folders: number[] = [];
		for (const e of entries) {
			const isDir = e.isDirectory();
			if (e.name.startsWith('.') || (!isDir && !e.isFile())) continue;
			if (home && !isDir) { report.notes.push(`${me.name}/${e.name}: solto, fora de pasta`); known.delete(e.name); continue; }
			if (/[\u0000-\u001f\ufffd]/.test(e.name) || !cleanName(e.name)) { report.notes.push(me.private_to === null ? `${me.name}/${e.name}: nome ilegível` : `${account}: um arquivo em pasta privada tem nome ilegível`); continue; }
			let key; try { key = statKey(join(dir, e.name)); } catch { continue; }
			let n = known.get(e.name); known.delete(e.name);
			if (n && !!n.is_folder !== isDir) { run('DELETE FROM node WHERE id = ?', n.id); n = undefined; }
			if (!n) {
				const moved = get<Node>('SELECT * FROM node WHERE fskey = ? AND is_folder = ? AND trashed_at IS NULL AND parent_id <> 1', key.fskey, isDir ? 1 : 0);
				if (moved && (isDir || moved.size === key.size) && !existsSync(pathOf(moved.id)) && !inside(id, moved.id)) {
					run('UPDATE node SET parent_id = ?, name = ?, sort_key = ? WHERE id = ?', id, e.name, sortKey(e.name), moved.id);
					inherit(moved.id); reindex(moved.id); n = { ...moved, name: e.name };
				}
			}
			let nid: number;
			if (!n) { nid = register(id, e.name, isDir, key); report.added++; }
			else {
				nid = n.id;
				const changed = !isDir && (n.size !== key.size || n.mtime_ms !== key.mtime_ms);
				if (n.missing_at || changed || n.fskey !== key.fskey) run('UPDATE node SET missing_at = NULL, size = ?, mtime_ms = ?, fskey = ? WHERE id = ?', isDir ? null : key.size, key.mtime_ms, key.fskey, nid);
				if (changed && n.media !== 'other' && n.media !== 'audio') enqueue('process', nid);
			}
			if (isDir) folders.push(nid);
			else if (e.name === 'ComicInfo.xml' && !n) enqueue('process', id);
		}
		for (const n of known.values()) if (!n.missing_at) vanish(n.id);
		return folders;
	});
}
const inside = (id: number, ancestor: number) => !!get(`WITH RECURSIVE up(id) AS (SELECT :id UNION ALL SELECT n.parent_id FROM node n JOIN up ON n.id = up.id WHERE n.parent_id IS NOT NULL) SELECT 1 FROM up WHERE id = :a`, { id, a: ancestor });
