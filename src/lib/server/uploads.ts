import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CHUNK, Fail, TMP } from './config.ts';
import { all, get, run, tx } from './db.ts';
import { cleanName, enqueue, freeName, needLibrary, pathOf, register, roomFor, statKey, target } from './nodes.ts';
import { isArchive } from '../text.ts';
import type { User } from './auth.ts';

type Upload = { id: string; user_id: number; parent_id: number; name: string; size: number; mtime_ms: number; extract: number; created_at: number };
const fileOf = (id: string) => join(TMP, id);
const received = (id: string) => statSync(fileOf(id), { throwIfNoEntry: false })?.size ?? 0;
const mine = (id: string, u: User) => {
	const r = get<Upload>('SELECT * FROM upload WHERE id = ? AND user_id = ?', id, u.id);
	if (!r) throw new Fail(404, 'Este envio não existe mais. Comece de novo.');
	return r;
};

export function start(b: { name: string; size: number; mtime?: number; parentId: number; extract?: boolean }, u: User) {
	needLibrary();
	const name = cleanName(String(b.name ?? ''));
	if (!name || !Number.isSafeInteger(b.size) || b.size < 0) throw new Fail(422, 'Arquivo inválido.');
	target(Number(b.parentId), u);
	// space already promised to other uploads; those idle for over an hour do not hold any
	const recent = Date.now() - 3_600_000, waiting = all<Upload>('SELECT * FROM upload').reduce((s, r) => { const f = statSync(fileOf(r.id), { throwIfNoEntry: false }); return Math.max(r.created_at, f?.mtimeMs ?? 0) < recent ? s : s + r.size - (f?.size ?? 0); }, 0);
	roomFor(b.size + waiting);
	const id = randomBytes(16).toString('hex'), mtime = Number.isSafeInteger(b.mtime) && b.mtime! > 0 && b.mtime! <= Date.now() ? b.mtime! : Date.now();
	mkdirSync(TMP, { recursive: true });
	run('INSERT INTO upload VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, u.id, b.parentId, name, b.size, mtime, b.extract && isArchive(name) ? 1 : 0, Date.now());
	return { id, received: 0, chunkSize: CHUNK };
}
export const pending = (u: User) => all<Upload>('SELECT * FROM upload WHERE user_id = ? ORDER BY created_at', u.id)
	.map((r) => ({ id: r.id, name: r.name, size: r.size, mtime: r.mtime_ms, parentId: r.parent_id, received: received(r.id), chunkSize: CHUNK }));
export const status = (id: string, u: User) => { mine(id, u); return { received: received(id), chunkSize: CHUNK }; };
export function cancel(id: string, u: User) { mine(id, u); if (busy.has(id)) throw new Fail(409, 'Ainda recebendo uma parte. Tente de novo.'); rmSync(fileOf(id), { force: true }); run('DELETE FROM upload WHERE id = ?', id); }

const busy = new Set<string>();
/** Appends a chunk. The offset is always the file size: there is no counter to drift. */
export async function append(id: string, offset: number, body: NodeJS.ReadableStream | null, u: User) {
	needLibrary();
	const r = mine(id, u);
	if (busy.has(id)) throw new Fail(423, 'Outra parte deste envio ainda está chegando.');
	busy.add(id);
	try {
		const have = received(id);
		if (offset !== have) return { received: have, conflict: true };
		roomFor(r.size - have);   // a resumed upload may no longer fit
		let n = have;
		const guard = new Transform({ transform(b, _, next) { n += b.length; n > r.size ? next(new Fail(422, 'Chegaram mais dados do que o esperado.')) : next(null, b); } });
		writeFileSync(fileOf(id), '', { flag: 'a' });   // empty files must exist too
		if (body) await pipeline(body, guard, createWriteStream(fileOf(id), { flags: 'a' }));
		if (n < r.size) return { received: n };
		return { received: n, nodeId: finish(r, u) };
	} finally { busy.delete(id); }
}
function finish(r: Upload, u: User) {
	return tx(() => {
		target(r.parent_id, u);
		const name = freeName(r.parent_id, r.name, false), tmp = fileOf(r.id);
		utimesSync(tmp, new Date(), new Date(r.mtime_ms));
		const id = register(r.parent_id, name, false, statKey(tmp));
		if (r.extract) { run("DELETE FROM job WHERE node_id = ? AND kind = 'process'", id); enqueue('extract', id); }
		run('DELETE FROM upload WHERE id = ?', r.id);
		renameSync(tmp, join(pathOf(r.parent_id), name));
		return id;
	});
}
