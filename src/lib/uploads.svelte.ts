import { refreshAll } from '$app/navigation';
import { call } from './api.ts';
import { size } from './text.ts';

type Task = { file: File; parentId: number; folder: string; extract: boolean };
type Pending = { id: string; name: string; size: number; mtime: number; parentId: number; received: number; chunkSize: number };
class Halt extends Error {}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Upload queue. One file at a time, in chunks that fit Cloudflare's limit. */
class Uploads {
	text = $state(''); percent = $state(0); active = $state(false); open = $state(false); failed = $state<string[]>([]); files = $state<File[]>([]);
	#queue: Task[] = [];
	ask(files: File[] = []) { this.files = files; this.open = true; }
	add(t: Task[]) { this.#queue.push(...t); if (!this.active) void this.#run(); }
	async #run() {
		this.active = true; this.failed = []; let done = 0, last = '';
		for (let t; (t = this.#queue.shift()); ) {
			try { await this.#send(t); done++; last = t.folder; } catch (e) { this.failed.push(`${t.file.name}: ${(e as Error).message}`); }
			if (!this.#queue.length || done % 5 === 0) await refreshAll();
		}
		this.active = false;
		for (const s of [3, 10, 30]) setTimeout(() => refreshAll(), s * 1000);   // covers and artbooks are ready shortly after
		this.text = done ? `${done === 1 ? 'Guardado' : `${done} arquivos guardados`} em ${last}.` : '';
		setTimeout(() => { if (!this.active) this.text = ''; }, 4000);
	}
	async #send({ file, parentId, folder, extract }: Task) {
		// the same file, to the same folder, resumes where it stopped
		const old = (await call<Pending[]>('/api/uploads')).find((p) => p.name === file.name && p.size === file.size && p.mtime === file.lastModified && p.parentId === parentId);
		const up = old ?? (await call<Pending>('/api/uploads', 'POST', { name: file.name, size: file.size, mtime: file.lastModified, parentId, extract }));
		let at = up.received, tries = 0, sentAll = false;
		const show = (n: number) => { this.percent = file.size ? (n / file.size) * 100 : 100; this.text = `Enviando ${file.name} para ${folder}: ${size(n)} de ${size(file.size)}${this.#queue.length ? `. Faltam mais ${this.#queue.length}` : ''}`; };
		show(at);
		for (;;) {
			const part = file.slice(at, at + up.chunkSize), r = await put(`/api/uploads/${up.id}?offset=${at}`, part, (n) => show(at + n));
			if (r.status === 200) { if (r.body.nodeId) return; at = r.body.received; tries = 0; show(at); continue; }
			if (r.status === 409 && typeof r.body?.received === 'number') { at = r.body.received; continue; }
			if (r.status === 404 && sentAll) return;   // the last chunk arrived, but the response was lost
			if ([401, 403, 404, 413, 422, 507].includes(r.status)) throw new Halt(r.body?.message ?? 'O servidor recusou o envio.');
			sentAll = at + part.size >= file.size;
			this.text = r.status ? `O servidor não respondeu. Continua de ${size(at)} em instantes.` : `Sem conexão. Continua de ${size(at)} quando ela voltar.`;
			await wait(Math.min(30_000, 1000 * 2 ** tries++));
			const s = await fetch(`/api/uploads/${up.id}`).then(async (x) => ({ status: x.status, body: await x.json() })).catch(() => null);
			if (s?.status === 404 && sentAll) return;
			if (s?.status === 200) at = s.body.received;
		}
	}
}
/** XHR, because fetch does not report upload progress. */
function put(url: string, data: Blob, progress: (n: number) => void) {
	return new Promise<{ status: number; body: { received: number; nodeId?: number; message?: string } }>((ok) => {
		const x = new XMLHttpRequest(); x.open('PUT', url); x.setRequestHeader('content-type', 'application/octet-stream');
		x.upload.onprogress = (e) => progress(e.loaded);
		x.onloadend = () => { let body; try { body = JSON.parse(x.responseText); } catch { body = {}; } ok({ status: x.status, body }); };
		x.send(data);
	});
}
export const uploads = new Uploads();
