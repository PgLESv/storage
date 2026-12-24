import { linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';
import { BSDTAR, Fail, LIBRARY, MIN_FREE } from './config.ts';
import { exec } from './exec.ts';
import { cleanName, freeBytes, numbered } from './nodes.ts';

const junk = /^(__MACOSX|Thumbs\.db|desktop\.ini|\..*)$/i;
const glob = (s: string) => s.replace(/[\\*?[\]]/g, '\\$&');
/** Windows tar cannot open names outside the code page; on Linux the path is used as is. */
async function tar(file: string, args: (f: string) => string[], o?: Parameters<typeof exec>[2]) {
	if (process.platform !== 'win32') return exec(BSDTAR, args(file), o);
	const dir = mkdtempSync(join(LIBRARY, '.tmp-')), link = join(dir, 'a' + extname(file));
	try { linkSync(file, link); return await exec(BSDTAR, args(link), o); } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Reads one file from inside the archive without extracting the rest. */
export const readEntry = (file: string, entry: string, max = 32e6) => tar(file, (f) => ['-xOf', f, '--', glob(entry)], { max });

/** Old Japanese ZIPs store names in Shift-JIS. */
export function decodeName(b: Buffer) {
	for (const enc of ['utf-8', 'shift_jis']) try { return new TextDecoder(enc, { fatal: true }).decode(b); } catch { /* try the next one */ }
	return b.toString('latin1');
}

/** Extracts into an empty folder, within limits, and keeps only regular files and folders with safe names. */
export async function extract(file: string, dir: string) {
	mkdirSync(dir, { recursive: true });
	const limit = { bytes: Math.min(freeBytes(dir) - MIN_FREE, 50e9), files: 20_000 }, stop = new AbortController(); let why = '';
	const watch = setInterval(() => { try { const t = measure(dir); if (t.bytes > limit.bytes) why = 'O conteúdo extraído não cabe no disco.'; else if (t.files > limit.files) why = 'O pacote tem arquivos demais.'; } catch { /* changed while reading */ } if (why) stop.abort(); }, 1000);
	try { await tar(file, (f) => ['-xf', f, '-C', dir, '--no-same-owner', '--no-same-permissions'], { timeout: 60 * 60_000, signal: stop.signal }); }
	catch (e) { throw new Fail(422, why || `Não consegui abrir o pacote. ${(e as Error).message}`); }
	finally { clearInterval(watch); }
	const t = measure(dir);
	if (t.bytes > limit.bytes || t.files > limit.files) throw new Fail(422, 'O pacote é grande demais.');
	tidy(dir);
	let root = dir;
	for (;;) { const l = readdirSync(root, { withFileTypes: true }); if (l.length !== 1 || !l[0].isDirectory()) break; root = join(root, l[0].name); }
	if (!readdirSync(root).length) throw new Fail(422, 'O pacote está vazio.');
	return root;
}
const under = (dir: Buffer, name: Buffer) => Buffer.concat([dir, Buffer.from('/'), name]);   // Buffer: names may not be valid UTF-8
function measure(root: string) {
	let bytes = 0, files = 0;
	const walk = (dir: Buffer) => { for (const name of readdirSync(dir, { encoding: 'buffer' })) { files++; const p = under(dir, name), s = lstatSync(p); if (s.isDirectory()) walk(p); else bytes += s.size; } };
	walk(Buffer.from(root));
	return { bytes, files };
}
function tidy(dir: string) {
	const used = new Set<string>();
	for (const raw of readdirSync(Buffer.from(dir), { encoding: 'buffer' })) {
		const at = under(Buffer.from(dir), raw), s = lstatSync(at), old = decodeName(raw), base = cleanName(old);
		if (junk.test(old) || !base || (!s.isDirectory() && !s.isFile()) || (s.isFile() && s.nlink > 1)) { rmSync(at, { recursive: true, force: true }); continue; }
		let name = base; for (let i = 2; used.has(name.toLowerCase()); i++) name = numbered(base, i, s.isDirectory());
		used.add(name.toLowerCase());
		const to = join(dir, name);
		if (!raw.equals(Buffer.from(name))) renameSync(at, to);
		if (s.isDirectory()) tidy(to);
	}
}
