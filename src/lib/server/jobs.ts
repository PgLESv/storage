import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { extract } from './archive.ts';
import { pack, queueUnseen } from './compact.ts';
import { DATA, DAY, Fail, TMP } from './config.ts';
import { all, db, get, run, tx } from './db.ts';
import { guess, processNode, pruneCache, saveMeta } from './media.ts';
import { cleanName, emptyOld, enqueue, freeName, libraryReady, needLibrary, pathOf, register, statKey, type Node } from './nodes.ts';
import { scan } from './scan.ts';
import { stopReader, suggestTitle } from './translate.ts';
import { convert } from './video.ts';

type Job = { id: number; kind: 'process' | 'extract' | 'convert' | 'pack'; node_id: number; keep: number; attempts: number };
const waits = [60_000, 5 * 60_000, 30 * 60_000];

/** Opens the archive and replaces it with an artbook folder. The archive is removed only once the folder is ready. */
async function extractNode(n: Node, keep: boolean) {
	const dir = join(TMP, `x-${n.id}`);
	rmSync(dir, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
	try {
		const root = await extract(pathOf(n.id), dir), base = n.name.slice(0, -extname(n.name).length);
		needLibrary();
		const [id, old] = tx(() => {
			const now = get<Node>('SELECT * FROM node WHERE id = ? AND trashed_at IS NULL AND missing_at IS NULL', n.id);
			if (!now) throw new Fail(410, 'O pacote saiu da pasta durante a extração.');
			const name = freeName(now.parent_id!, cleanName(base) || 'Artbook', true);
			const id = register(now.parent_id!, name, true, statKey(root), 'gallery');
			saveMeta(id, guess(base)); adopt(id, root);
			if (existsSync(join(root, 'ComicInfo.xml'))) enqueue('process', id);
			const old = pathOf(n.id);
			renameSync(root, pathOf(id));
			if (!keep) run('DELETE FROM node WHERE id = ?', n.id);
			return [id, old];
		});
		if (!keep) rmSync(old, { force: true });
		suggestTitle(id);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}
function adopt(parent: number, dir: string) {
	for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name), id = register(parent, e.name, e.isDirectory(), statKey(p)); if (e.isDirectory()) adopt(id, p); }
}

async function work(j: Job) {
	const n = get<Node>('SELECT * FROM node WHERE id = ?', j.node_id);
	if (!n || n.missing_at || n.trashed_at) return;
	if (j.kind === 'extract') await extractNode(n, !!j.keep);
	else if (j.kind === 'convert') await convert(n);
	else if (j.kind === 'pack') await pack(n);
	else { await processNode(n); suggestTitle(n.id); }
}
let stopping = false;
/** One queue step. Returns false when there was nothing to do. Slow work (videos, then compacting) has its own queue, so a movie does not hold back other covers. */
export async function step(slow = false) {
	if (!libraryReady()) return false;
	const j = get<Job>(`UPDATE job SET status = 'running', attempts = attempts + 1 WHERE id = (SELECT id FROM job WHERE status = 'pending' AND run_after <= ? AND (kind IN ('convert', 'pack')) = ? ORDER BY kind IN ('extract', 'convert') DESC, id LIMIT 1) RETURNING *`, Date.now(), slow ? 1 : 0);
	if (!j) return false;
	try { await work(j); run('DELETE FROM job WHERE id = ?', j.id); }
	catch (e) {
		const msg = (e as Error).message.slice(0, 500), final = e instanceof Fail || j.attempts >= waits.length;
		run('UPDATE job SET status = ?, run_after = ?, error = ? WHERE id = ?', final ? 'failed' : 'pending', Date.now() + (waits[j.attempts - 1] ?? 0), msg, j.id);
	}
	return true;
}
async function loop(slow: boolean) { while (!stopping) { let busy = false; try { busy = await step(slow); } catch (e) { console.error('queue:', e); } if (!busy) await new Promise((r) => setTimeout(r, 1000)); } }

export function backup() {
	const dir = join(DATA, 'backup'), tmp = join(dir, 'storage.tmp');
	mkdirSync(dir, { recursive: true }); rmSync(tmp, { force: true });
	db.prepare('VACUUM INTO ?').run(tmp);
	renameSync(tmp, join(dir, 'storage.db'));
}
export function nightly() {
	for (const f of [backup, () => { if (libraryReady()) emptyOld(); }, queueUnseen, pruneCache, () => { run('DELETE FROM session WHERE expires_at < ?', Date.now()); }, () => { run('DELETE FROM translation WHERE created_at < ?', Date.now() - 90 * DAY); }]) try { f(); } catch (e) { console.error('rotina da noite:', e); }
}
/** Resumes what was running when the site stopped. After 3 stops the job is marked as failed: the file itself may be what brings the site down. */
export const resume = () => run(`UPDATE job SET status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'pending' END, error = CASE WHEN attempts >= 3 THEN 'O site parou 3 vezes ao abrir este arquivo.' END WHERE status = 'running'`);
export function startWorker() {
	const g = globalThis as { storageWorker?: boolean };
	if (g.storageWorker) return; g.storageWorker = true;
	resume();
	const look = () => scan().catch((e) => console.error('scan:', e));
	look(); setInterval(look, 30 * 60_000).unref();
	let day = new Date().getDate();
	setInterval(() => { const d = new Date(); if (d.getDate() !== day && d.getHours() >= 3) { day = d.getDate(); nightly(); } }, 10 * 60_000).unref();
	if (!existsSync(join(DATA, 'backup', 'storage.db'))) try { backup(); } catch (e) { console.error('backup:', e); }
	process.once('sveltekit:shutdown', () => { stopping = true; stopReader(); });
	void loop(false); void loop(true);
}
export const failures = () => all<{ id: number; kind: string; error: string; name: string; owner: string }>(`SELECT j.id, j.kind, CASE WHEN n.private_to IS NULL THEN j.error ELSE 'Só o dono pode ver os detalhes.' END AS error, CASE WHEN n.private_to IS NULL THEN n.name ELSE 'item em pasta privada' END AS name, u.name AS owner
	FROM job j JOIN node n ON n.id = j.node_id JOIN user u ON u.id = n.owner_id WHERE j.status = 'failed' ORDER BY j.id DESC LIMIT 100`);
export const retry = () => run("UPDATE job SET status = 'pending', attempts = 0, run_after = 0 WHERE status = 'failed'");
