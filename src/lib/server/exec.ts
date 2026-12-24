import { spawn } from 'node:child_process';
import { setPriority } from 'node:os';

/** Runs an external program with a time limit. No shell: file names never become commands. */
export function exec(cmd: string, args: string[], o: { timeout?: number; signal?: AbortSignal; max?: number; calm?: boolean } = {}): Promise<Buffer> {
	return new Promise((ok, fail) => {
		const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, signal: o.signal });
		if (o.calm && p.pid) try { setPriority(p.pid, 10); } catch { /* already finished */ }   // yields to the site
		const out: Buffer[] = []; let size = 0, err = '';
		const timer = setTimeout(() => { err = 'demorou demais'; p.kill('SIGKILL'); }, o.timeout ?? 60_000);
		p.stdout.on('data', (b: Buffer) => { size += b.length; if (size > (o.max ?? 64e6)) { err = 'resposta grande demais'; p.kill('SIGKILL'); } else out.push(b); });
		p.stderr.on('data', (b: Buffer) => { if (err.length < 2000) err += b; });
		p.on('error', (e) => { clearTimeout(timer); fail(e); });
		p.on('close', (code) => { clearTimeout(timer); code === 0 ? ok(Buffer.concat(out)) : fail(new Error(`${cmd}: ${err.trim().slice(0, 500) || `código ${code}`}`)); });
	});
}
