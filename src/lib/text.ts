/* Text helpers shared by the server and the browser */
export const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
export const size = (n: number) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return `${n.toLocaleString('pt-BR', { maximumFractionDigits: n < 10 && i ? 1 : 0 })} ${u[i]}`; };
export const isArchive = (name: string) => /\.(zip|rar|7z|cbz|cbr|cb7)$/i.test(name);
export const japanese = (s: string) => /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/.test(s);
/** "結衣 = Yui", one per line. Incomplete lines are ignored. */
export const parseNames = (s: string) => s.split('\n').map((l) => l.split(/[=＝]/, 2).map((x) => x.trim().slice(0, 60))).filter((p): p is [string, string] => !!p[0] && !!p[1]).slice(0, 200);
/** Volume number from the name: "Vol. 3", "v05 (2009)", "第１２巻", "Title 04", "上". Roman numerals are not recognized. */
export function volumeOf(name: string) {
	const s = name.normalize('NFKC').replace(/\.(epub|mobi|azw3?|fb2|cb[zr7]|zip|rar|7z|pdf)$/i, '').replace(/[([](?:19|20)\d\d[^)\]]*[)\]]/g, ' ');
	const m = /(?:\bvol(?:ume)?s?\.?|\bv\.?|\btomo|\blivro|\bbook|第|#)\s*(\d+(?:\.\d+)?)/i.exec(s) ?? /(\d+(?:\.\d+)?)\s*[巻冊]/.exec(s) ?? /(?:^|[\s_\-(])(\d{1,3}(?:\.\d+)?)\s*(?:[)\]]|$|[([])/.exec(s);
	if (m) return Number(m[1]);
	const k = /[\s(](上|中|下)\)?\s*$/.exec(s); return k ? '上中下'.indexOf(k[1]) + 1 : null;
}
/** Missing volumes, from 1 to the total (or to the highest one present): "2, 5 a 7". */
export function missing(have: number[], total: number | null) {
	const set = new Set(have), out: string[] = [], end = Math.min(5000, Math.max(total ?? 0, ...have.map(Math.floor)));
	for (let i = 1; i <= end; i++) if (!set.has(i)) { const a = i; while (i < end && !set.has(i + 1)) i++; out.push(a === i ? `${a}` : i === a + 1 ? `${a}, ${i}` : `${a} a ${i}`); }
	return out.join(', ');
}
/** "A, B、C" becomes one entry per person. */
export const people = (s: string) => s.split(/[,、;]/).map((x) => x.trim()).filter(Boolean);
/** A real extension: short, no spaces. "Vol. 1 - The beginning" has none. */
export const extOf = (name: string) => /(?<=.)\.[^.\s]{1,15}$/u.exec(name)?.[0] ?? '';
