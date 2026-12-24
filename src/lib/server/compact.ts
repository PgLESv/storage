import { existsSync, fsyncSync, closeSync, mkdirSync, openSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CJXL, COMPACT_DAYS, DAY, DJXL, Fail, TMP } from './config.ts';
import { get, run, tx } from './db.ts';
import { exec } from './exec.ts';
import { needLibrary, PACKED, pathOf, roomFor, statKey, type Node } from './nodes.ts';

/* JPEG photos nobody has opened for a while are kept as lossless JPEG XL. Opening one brings the very same file back, byte for byte.
   PNG stays out: the pixels would come back, but not the same file */
const jpg = /\.(jpe?g|jfif)$/i;
const node = (id: number) => get<Node>('SELECT * FROM node WHERE id = ?', id);

/** Notes that these photos were seen. Once a day is enough. */
export const touch = (ids: number[]) => run(`UPDATE node SET seen_at = :now WHERE id IN (SELECT value FROM json_each(:ids)) AND media = 'image' AND coalesce(seen_at, created_at) < :now - ${DAY}`, { ids: JSON.stringify(ids), now: Date.now() });

export function queueUnseen() {
	if (COMPACT_DAYS > 0) run(`INSERT OR IGNORE INTO job (kind, node_id) SELECT 'pack', id FROM node WHERE media = 'image' AND packed IS NULL AND size > 50000 AND trashed_at IS NULL AND missing_at IS NULL
		AND (name LIKE '%.jpg' OR name LIKE '%.jpeg' OR name LIKE '%.jfif') AND coalesce(seen_at, created_at) < ?`, Date.now() - COMPACT_DAYS * DAY);
}

/** Puts the new file in place of the old one, which is removed only after the new one is on the disk and in the database. false = the photo changed meanwhile, and nothing was done. */
function swap(n: Node, made: string, packed: number | null) {
	const fd = openSync(made, 'r+'); try { fsyncSync(fd); } finally { closeSync(fd); }
	const date = (n.mtime_ms! + 0.5) / 1000; utimesSync(made, date, date);   // the half keeps rounding from losing a millisecond
	const old = tx(() => {
		const now = node(n.id); if (!now || now.missing_at || now.trashed_at || now.packed !== n.packed || now.seen_at !== n.seen_at || now.mtime_ms !== n.mtime_ms) return;
		const from = pathOf(n.id), was = statKey(from), key = statKey(made); if (was.size !== (n.packed || n.size) || was.mtime_ms !== n.mtime_ms) return;
		run('UPDATE node SET packed = ?, size = ?, fskey = ? WHERE id = ?', packed, packed ? n.size : key.size, key.fskey, n.id);
		const to = pathOf(n.id); if (existsSync(to)) throw new Fail(409, 'Há outro arquivo com o mesmo nome no disco.');
		renameSync(made, to); return from;
	});
	if (old) rmSync(old);
	return !!old;
}

export async function pack(n: Node) {
	if (!COMPACT_DAYS || n.packed !== null || !jpg.test(n.name) || (n.seen_at ?? n.created_at) > Date.now() - COMPACT_DAYS * DAY) return;
	needLibrary(); roomFor(2 * n.size!); mkdirSync(TMP, { recursive: true });
	const path = pathOf(n.id), small = join(TMP, `c-${n.id}.jxl`), back = join(TMP, `c-${n.id}.jpg`);
	const same = async () => {
		try { await exec(CJXL, [path, small, '--quiet', '--lossless_jpeg=1', '--num_threads=0'], { calm: true }); await exec(DJXL, [small, back, '--quiet', '--num_threads=0'], { calm: true }); }
		catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw e; return false; }   // a file it cannot read stays as it is; a missing program is a real failure
		return statSync(small).size < n.size! * 0.95 && (await readFile(path)).equals(await readFile(back));
	};
	try {
		if (Buffer.byteLength(n.name + PACKED) <= 255 && await same()) swap(n, small, statSync(small).size);
		else run('UPDATE node SET packed = 0 WHERE id = ? AND packed IS NULL', n.id);   // 0 = tried, not worth it
	} finally { rmSync(small, { force: true }); rmSync(back, { force: true }); }
}

const opening = new Map<number, Promise<void>>();
async function unpack(n: Node) {
	const out = join(TMP, `o-${n.id}.jpg`); mkdirSync(TMP, { recursive: true });
	try { await exec(DJXL, [pathOf(n.id), out, '--quiet', '--num_threads=0']); if (!swap(n, out, null)) throw new Fail(409, 'A foto mudou no disco agora há pouco. Tente de novo.'); } finally { rmSync(out, { force: true }); }
}
/** Path of the photo as it was sent. If it was compacted, it goes back to normal first. */
export async function original(id: number) {
	touch([id]);
	const n = node(id);
	if (n?.packed) { let p = opening.get(id); if (!p) { p = unpack(n).finally(() => opening.delete(id)); opening.set(id, p); } await p; }
	return pathOf(id);
}
export const compacted = () => get<{ n: number; saved: number }>('SELECT count(*) AS n, coalesce(sum(size - packed), 0) AS saved FROM node WHERE packed > 0')!;
