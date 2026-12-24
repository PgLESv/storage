import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Fail, NDLOCR, OLLAMA_URL, PYTHON, TRANSLATE_MODEL } from './config.ts';
import { get, run } from './db.ts';
import { pdf, saveMeta } from './media.ts';
import { japanese } from '../text.ts';
import type { Area, Block } from '../types.ts';

export type Lang = 'pt' | 'en';
type Line = { text: string; box: Area };
const VERSION = 3;   // bump when the OCR or the prompt changes: discards the old cache
const langs = { pt: 'Portuguese (pt-BR)', en: 'English (en)' };

/* Cache. Identical simultaneous requests become one, and the answer does not depend on the connection staying open */
const running = new Map<string, Promise<unknown>>();
export function cached<T>(parts: unknown[], make: () => Promise<T>): Promise<T> {
	const key = createHash('sha256').update(JSON.stringify([VERSION, TRANSLATE_MODEL, ...parts])).digest('hex');
	const hit = get<{ result: string }>('SELECT result FROM translation WHERE key = ?', key);
	if (hit) return Promise.resolve(JSON.parse(hit.result) as T);
	let p = running.get(key) as Promise<T> | undefined;
	if (!p) {
		p = make().then((r) => { run('INSERT OR REPLACE INTO translation VALUES (?, ?, ?)', key, JSON.stringify(r), Date.now()); return r; }).finally(() => running.delete(key));
		p.catch(() => {}); running.set(key, p);
	}
	return p;
}
/** One task at a time: neither the GPU nor the CPU gains from running several. */
function line() { let last: Promise<unknown> = Promise.resolve(); return <T>(fn: () => Promise<T>): Promise<T> => { const p = last.then(fn, fn); last = p.catch(() => {}); return p; }; }
const gpu = line(), cpu = line();

/* Translation: TranslateGemma on Ollama, with the prompt in the format the model expects */
async function ask(content: string) {
	if (!OLLAMA_URL) throw new Fail(503, 'O tradutor não está instalado neste servidor.');
	let r: Response;
	try {
		r = await fetch(`${OLLAMA_URL}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10 * 60_000),
			body: JSON.stringify({ model: TRANSLATE_MODEL, stream: false, options: { temperature: 0, num_predict: 2048 }, messages: [{ role: 'user', content }] }) });
	} catch { throw new Fail(503, 'O tradutor está desligado. O que já foi traduzido continua disponível.'); }
	if (r.status === 404) throw new Fail(503, `O modelo ${TRANSLATE_MODEL} ainda não foi baixado no servidor.`);
	if (!r.ok) throw new Fail(502, 'O tradutor falhou. Tente de novo.');
	return ((await r.json()) as { message: { content: string } }).message.content.trim();
}
const intro = (to: Lang) => `You are a professional Japanese (ja) to ${langs[to]} translator. Your goal is to accurately convey the meaning and nuances of the original Japanese text while adhering to ${langs[to].split(' ')[0]} grammar, vocabulary, and cultural sensitivities.\nProduce only the ${langs[to].split(' ')[0]} translation, without any additional explanations or commentary. `;
type Names = Map<string, string>;
const listed = (names?: Names, text?: string) => { const l = [...(names ?? [])].filter(([ja]) => text === undefined || text.includes(ja)).map((p) => p.join(' = ')); return l.length ? [l.join(', ')] : []; };
export const translateText = (text: string, to: Lang, names?: Names) => cached(['text', to, text, ...listed(names, text)], () => gpu(() => ask(`${intro(to)}${listed(names, text).map((l) => `These are names of characters and places, never common words: ${l}.\n\n`)}Please translate the following Japanese text into ${langs[to].split(' ')[0]}:\n\n\n${text}`)));

/* OCR: a process that stays open while in use, because loading the models takes seconds */
type Reader = { p: ChildProcessWithoutNullStreams; ready: Promise<void>; waiting: Map<number, { ok: (b: Line[][]) => void; fail: (e: Error) => void }> };
let ocr: Reader | undefined;
let idle: NodeJS.Timeout | undefined, seq = 0;
function reader(): Reader {
	if (ocr) return ocr;
	if (!NDLOCR) throw new Fail(503, 'O leitor de japonês não está instalado neste servidor.');
	const p = spawn(PYTHON, [join(process.cwd(), 'ocr/ocr.py'), NDLOCR], { windowsHide: true }), waiting: Reader['waiting'] = new Map();
	const me: Reader = (ocr = { p, waiting, ready: new Promise<void>((ok, fail) => {
		let err = ''; p.stderr.on('data', (b) => { err = (err + b).slice(-2000); });
		p.stdin.on('error', () => {});
		createInterface({ input: p.stdout }).on('line', (l) => {
			if (l === 'pronto') return ok();
			const a = JSON.parse(l) as { id: number; blocks?: Line[][]; error?: string }, w = waiting.get(a.id); waiting.delete(a.id);
			a.blocks ? w?.ok(a.blocks) : w?.fail(new Error(a.error));
		});
		const end = (e?: Error) => { if (ocr === me) ocr = undefined; const x = new Fail(502, 'O leitor de japonês parou. Tente de novo.'); if (err || e) console.error('ocr:', e?.message ?? err); fail(x); for (const w of waiting.values()) w.fail(x); waiting.clear(); };
		p.on('error', end); p.on('close', () => end());
	}) });
	me.ready.catch(() => {});
	return me;
}
const readImage = (path: string, area?: Area) => cpu(async () => {
	clearTimeout(idle);
	const r = reader(); await r.ready;
	const id = ++seq, stuck = setTimeout(() => r.p.kill('SIGKILL'), 5 * 60_000);
	try { return await new Promise<Line[][]>((ok, fail) => { r.waiting.set(id, { ok, fail }); r.p.stdin.write(JSON.stringify({ id, path, area }) + '\n'); }); }
	finally { clearTimeout(stuck); clearTimeout(idle); idle = setTimeout(() => ocr?.p.kill(), 5 * 60_000); idle.unref(); }
});
export const stopReader = () => ocr?.p.kill();

/** Splits a block into sentences and works out which part of each line a sentence covers, assuming characters of equal size. */
export function sentences(lines: Line[]) {
	const tall = lines.filter((l) => l.box[3] - l.box[1] > l.box[2] - l.box[0]).length * 2 >= lines.length, parts: { ja: string; areas: Area[] }[] = [];
	let open = false;
	for (const { text, box: [x0, y0, x1, y1] } of lines) {
		let at = 0;
		for (const piece of text.match(/.*?[。！？!?]+[」』）)]*|.+$/g) ?? []) {
			const a = at / text.length, b = (at += piece.length) / text.length;
			const area: Area = tall ? [x0, y0 + (y1 - y0) * a, x1, y0 + (y1 - y0) * b] : [x0 + (x1 - x0) * a, y0, x0 + (x1 - x0) * b, y1], p = parts.at(-1);
			if (open && p) { p.ja += (/\w$/.test(p.ja) && /^\w/.test(piece) ? ' ' : '') + piece; p.areas.push(area); } else parts.push({ ja: piece, areas: [area] });
			open = !/[。！？!?][」』）)]*$/.test(piece);
		}
	}
	return parts;
}
const around = (b: Area[]): Area => [Math.min(...b.map((i) => i[0])), Math.min(...b.map((i) => i[1])), Math.max(...b.map((i) => i[2])), Math.max(...b.map((i) => i[3]))];
const withText = async (groups: Line[][], to: Lang, names?: Names): Promise<Block[]> => {
	const r: Block[] = [];
	for (const g of groups) { const parts: Block['parts'] = []; for (const p of sentences(g)) parts.push({ ...p, tr: japanese(p.ja) ? await translateText(p.ja, to, names) : p.ja }); r.push({ box: around(g.map((l) => l.box)), parts }); }
	return r;
};

/** Whole page. key identifies the page content (item, version and number). */
export const translatePage = (path: string, key: string, to: Lang, pdfPage?: { file: string; n: number }, names?: Names) => cached(['page', to, key, ...listed(names)], async () => {
	const blocks = await cached(['ocr', key], async () => (pdfPage && (await pdfText(pdfPage.file, pdfPage.n))) || readImage(path));
	return withText(blocks, to, names);
});
/** Selected region. Returns empty when unreadable: showing the image to the model made it invent text. */
export const translateArea = (path: string, key: string, area: Area, to: Lang, names?: Names) => cached(['area', to, key, area, ...listed(names)], async () => withText(await readImage(path, area), to, names));

/** PDFs with selectable text skip the OCR. */
async function pdfText(file: string, n: number): Promise<Line[][] | null> {
	const lines = JSON.parse((await pdf('text', file, String(n))).toString()) as Line[];
	return groupLines(lines.filter((l) => japanese(l.text)));
}
function groupLines(lines: Line[]) {
	if (!lines.length) return null;
	const r: { box: Area; lines: Line[] }[] = [];
	for (const l of lines) {
		const p = r.at(-1), b = l.box, h = b[3] - b[1], w = b[2] - b[0];
		const near = p && (h > w ? p.box[0] - b[2] < 1.3 * w && p.box[0] >= b[0] - w : b[1] - p.box[3] < 1.3 * h && b[1] >= p.box[1] - h && b[0] < p.box[2]);
		if (near) { p.lines.push(l); p.box = around([p.box, b]); }
		else r.push({ lines: [l], box: b });
	}
	return r.map((g) => g.lines);
}

/** Japanese titles get a suggested translation, so the work can be recognized and searched. */
export function suggestTitle(id: number) {
	const m = get<{ title: string | null; title_tr: string | null }>('SELECT title, title_tr FROM metadata WHERE node_id = ?', id);
	if (OLLAMA_URL && m?.title && !m.title_tr && japanese(m.title)) translateText(m.title, 'pt').then((t) => saveMeta(id, { title_tr: t.split('\n')[0].slice(0, 300) })).catch(() => {});
}
