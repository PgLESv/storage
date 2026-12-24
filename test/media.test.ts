import { root } from './setup.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { after, test } from 'node:test';
import sharp from 'sharp';
import { zip } from './zip.ts';

// Fake Ollama: answers "tr:" + the last line of the prompt
const asked: { model: string; messages: { content: string; images?: string[] }[] }[] = [];
const fake = createServer(async (q, r) => { const b = JSON.parse(Buffer.concat(await q.toArray()).toString()); asked.push(b); r.setHeader('content-type', 'application/json').end(JSON.stringify({ message: { content: 'tr:' + b.messages[0].content.split('\n').at(-1) } })); }).listen(0);
process.env.OLLAMA_URL = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
const auth = await import('../src/lib/server/auth.ts'), N = await import('../src/lib/server/nodes.ts'), Q = await import('../src/lib/server/queries.ts'), M = await import('../src/lib/server/media.ts'), T = await import('../src/lib/server/translate.ts'), V = await import('../src/lib/server/video.ts');
const { all, get, run } = await import('../src/lib/server/db.ts'), { step, backup } = await import('../src/lib/server/jobs.ts'), up = await import('../src/lib/server/uploads.ts'), { decodeName } = await import('../src/lib/server/archive.ts'), { LIBRARY, PYTHON } = await import('../src/lib/server/config.ts');
after(() => { fake.close(); T.stopReader(); });
await auth.provision('ana', true, true); const [ana] = auth.users();
const f = N.createFolder(N.homeOf(ana).id, 'Artbooks', false, ana);
const send = async (name: string, data: Buffer, extract = false) => { const s = up.start({ name, size: data.length, parentId: f, extract }, ana); return (await up.append(s.id, 0, Readable.from([data]), ana)).nodeId!; };
const work = async () => { while (await step()); };
const errors = () => all<{ error: string }>("SELECT error FROM job WHERE error IS NOT NULL").map((j) => j.error);
const img = (c: string, w = 300, h = 400) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).jpeg().toBuffer();
const red = await img('#c03020');

test('ZIP becomes an artbook: drops junk, unwraps, sorts, and suggests title and author', async () => {
	const inside = [10, 2, 1].map((i) => ({ name: `Livro/${i}.jpg`, data: red }));
	const z = await send('[Estúdio Kasa] 雨の停留所.zip', zip([...inside, { name: '__MACOSX/x', data: 'x' }, { name: 'Livro/Thumbs.db', data: 'x' }, { name: 'Livro/leia.txt', data: 'oi' }]), true);
	await work(); assert.deepEqual(errors(), []);
	assert.throws(() => N.seen(z, ana));
	const g = Q.children(f, ana).find((c) => c.kind === 'obra')!;
	assert.equal(g.title, '雨の停留所'); assert.equal(g.author, 'Estúdio Kasa'); assert.ok(g.cover);
	assert.deepEqual(M.leaves(g.id, ana).map((l) => N.seen(l.id, ana).name), ['1.jpg', '2.jpg', '10.jpg']);
	assert.deepEqual(readdirSync(N.pathOf(g.id)).sort(), ['1.jpg', '10.jpg', '2.jpg', 'leia.txt']);
	await new Promise((r) => setTimeout(r, 100)); assert.equal(Q.detail(g.id, ana).meta.titleTr, 'tr:雨の停留所');
	assert.equal(Q.search('停留', ana)[0].id, g.id); assert.ok(!existsSync(join(LIBRARY, '.tmp', `x-${z}`)));
});

test('a malicious ZIP neither writes outside the folder nor leaves links', async () => {
	const z = await send('mau.zip', zip([{ name: '1.jpg', data: red }, { name: 'atalho', data: '../../..', mode: 0o120777 }, { name: 'atalho/fuga.txt', data: 'x' }, { name: '../../fuga.txt', data: 'x' }, { name: '/fuga-abs.txt', data: 'x' }]), true);
	await work();
	for (const p of [root, LIBRARY, join(LIBRARY, 'ana'), join(LIBRARY, '.tmp'), '/']) for (const n of ['fuga.txt', 'fuga-abs.txt']) assert.ok(!existsSync(join(p, n)), join(p, n));
	const kept = get('SELECT 1 FROM node WHERE id = ?', z); if (kept) assert.ok(errors().length);   // rejected: the archive is still there, with the reason
	all("DELETE FROM job RETURNING 1");
});

test('Shift-JIS names', () => {
	assert.equal(decodeName(Buffer.from([0x89, 0x4a, 0x82, 0xcc, 0x92, 0xe2])), '雨の停'); assert.equal(decodeName(Buffer.from('雨.jpg')), '雨.jpg');
});

test('EPUB: metadata, cover and hand-edited fields', async () => {
	const opf = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>こころ &amp; eu</dc:title><dc:creator id="c">夏目漱石</dc:creator><dc:language>ja</dc:language><meta name="cover" content="capa"/></metadata><manifest><item id="capa" href="img/capa%201.jpg" media-type="image/jpeg"/></manifest><spine page-progression-direction="rtl"/></package>`;
	const id = await send('k.epub', zip([{ name: 'mimetype', data: 'application/epub+zip' }, { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="OPS/c.opf"/></rootfiles></container>' }, { name: 'OPS/c.opf', data: opf }, { name: 'OPS/img/capa 1.jpg', data: red }]));
	await work(); assert.deepEqual(errors(), []);
	const d = Q.detail(id, ana); assert.equal(d.meta.title, 'こころ & eu'); assert.equal(d.meta.author, '夏目漱石'); assert.equal(d.meta.rtl, true); assert.ok(d.node.cover);
	M.saveMeta(id, { title: 'Meu título' }, true); N.enqueue('process', id); await work(); assert.equal(Q.detail(id, ana).meta.title, 'Meu título');
});

test('CBZ: pages, ComicInfo and cover', async () => {
	const id = await send('c.cbz', zip([{ name: 'p10.jpg', data: red }, { name: 'p2.jpg', data: await img('#2040a0') }, { name: 'ComicInfo.xml', data: '<ComicInfo><Title>Título</Title><Manga>YesAndRightToLeft</Manga></ComicInfo>' }]));
	await work(); assert.deepEqual(errors(), []);
	assert.deepEqual(readdirSync(join(root, 'data/pages')).filter((d) => d.startsWith(`${id}-`)), []);   // importing does not leave a second copy of the pages
	assert.equal(Q.detail(id, ana).meta.title, 'Título'); assert.equal(Q.detail(id, ana).meta.rtl, true); assert.equal(await M.pageCount(N.seen(id, ana)), 2);
	assert.match(await M.pageFile(N.seen(id, ana), 1), /p2\.jpg$/); await assert.rejects(M.pageFile(N.seen(id, ana), 3));
	M.pruneCache(); assert.ok(existsSync(await M.pageFile(N.seen(id, ana), 1)));
});

test('a broken image fails with a reason, and only that one', async () => {
	const id = await send('ruim.jpg', Buffer.from('não é imagem')); await work();
	assert.equal(errors().length, 1); assert.equal(Q.detail(id, ana).node.kind, 'arquivo'); all('DELETE FROM job RETURNING 1');
});

test('videos get a thumbnail', { skip: spawnSync('ffmpeg', ['-version']).error && 'ffmpeg not found' }, async () => {
	const v = join(root, 'v.mp4'); spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=1:s=320x180', '-pix_fmt', 'yuv420p', v]);
	const id = await send('v.mp4', readFileSync(v)); await work(); assert.deepEqual(errors(), []); assert.equal(Q.detail(id, ana).node.kind, 'foto');
});

test('a playlist disguised as a video does not expose another file', { skip: spawnSync('ffmpeg', ['-version']).error && 'ffmpeg not found' }, async () => {
	const ts = join(root, 'segredo.ts'); spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=320x240:d=8', '-c:v', 'mpeg2video', '-bf', '0', '-g', '5', ts]); assert.ok(existsSync(ts));
	const list = Buffer.from(`#EXTM3U\n#EXT-X-TARGETDURATION:8\n#EXTINF:8,\nfile://${ts.replaceAll('\\', '/')}\n#EXT-X-ENDLIST\n`);
	for (const name of ['falso.mp4', 'falso.jpg']) { const id = await send(name, list); await work(); assert.ok(!Q.detail(id, ana).node.cover, name); }
	all('DELETE FROM job RETURNING 1');
});

test('chaptered artbook: cover, page count and search', async () => {
	await send('Obra em capítulos.zip', zip([{ name: 'O/cap 1/1.jpg', data: red }, { name: 'O/cap 1/2.jpg', data: red }, { name: 'O/cap 2/1.jpg', data: red }, { name: 'O/ComicInfo.xml', data: '<ComicInfo><Writer>Ana</Writer></ComicInfo>' }]), true); await work(); assert.deepEqual(errors(), []);
	const o = Q.children(f, ana).find((c) => c.name === 'Obra em capítulos')!; assert.equal(o.info, '3 páginas'); assert.ok(o.cover); assert.equal(M.leaves(o.id, ana).length, 3);
	const pages = new Set(M.leaves(o.id, ana).map((l) => l.id)); assert.ok(!Q.search('jpg', ana).some((r) => pages.has(r.id))); assert.ok(Q.search('obra capitulos', ana).some((r) => r.id === o.id));
	// a private chapter does not count, nor become the cover, for those who cannot see it
	await auth.provision('bia', false, true); const bia = auth.users().find((u) => u.name === 'bia')!, [c1] = Q.children(o.id, ana).filter((c) => c.name === 'cap 1'); N.setPrivate(c1.id, true, ana);
	const seen = Q.children(f, bia).find((c) => c.id === o.id)!; assert.equal(seen.info, '1 página'); assert.notEqual(seen.cover, o.cover);
});

test('book data: address with a stray % and volume 0', () => {
	const o = M.parseOpf('<package><metadata><title>a</title><meta name="calibre:series_index" content="0"/></metadata><manifest><item id="c" properties="cover-image" href="100%.jpg"/></manifest></package>');
	assert.equal(o.meta.title, 'a'); assert.equal(o.meta.series_index, 0); assert.equal(o.cover, '100%.jpg');
	assert.equal(M.parseComicInfo('<ComicInfo><Number>0</Number></ComicInfo>').series_index, 0); assert.equal(M.parseComicInfo('<ComicInfo><Number>x</Number></ComicInfo>').series_index, null);
});

test('video: decides what to convert', () => {
	const p = (format_name: string, v: string, pix_fmt: string, a?: string) => ({ format: { format_name }, streams: [{ codec_type: 'video', codec_name: v, pix_fmt }, ...(a ? [{ codec_type: 'audio', codec_name: a }] : [])] }), mp4 = 'mov,mp4,m4a,3gp,3g2,mj2', mkv = 'matroska,webm';
	assert.equal(V.plan(p(mp4, 'h264', 'yuv420p', 'aac'), 'a.mp4'), null); assert.equal(V.plan(p(mp4, 'h264', 'yuvj420p'), 'a.mov'), null); assert.equal(V.plan(p(mkv, 'vp8', 'yuv420p', 'vorbis'), 'a.webm'), null);
	assert.deepEqual(V.plan(p(mkv, 'h264', 'yuv420p', 'aac'), 'a.mkv'), { video: false, audio: false }); assert.deepEqual(V.plan(p(mp4, 'h264', 'yuv420p', 'ac3'), 'a.mp4'), { video: false, audio: true });
	assert.deepEqual(V.plan(p(mp4, 'hevc', 'yuv420p10le', 'aac'), 'a.mov'), { video: true, audio: false }); assert.deepEqual(V.plan(p(mp4, 'h264', 'yuv422p10le'), 'a.mp4'), { video: true, audio: false });
});

test('video: MKV and rotated HEVC get a copy, and the original stays', { skip: spawnSync('ffmpeg', ['-version']).error && 'ffmpeg not found' }, async () => {
	const ff = (...a: string[]) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a]); assert.equal(r.status, 0, String(r.stderr)); }, src = ['-f', 'lavfi', '-i', 'testsrc=d=2:s=640x360:r=25', '-f', 'lavfi', '-i', 'sine=d=2'];
	const at = (n: string) => join(root, n); ff(...src, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', at('a.mkv')); ff(...src, '-c:v', 'libx265', '-x265-params', 'log-level=none', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-c:a', 'aac', at('h.mp4'));
	const mov = readFileSync(at('h.mp4')), tkhd = mov.indexOf('tkhd') + 44; [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000].forEach((v, k) => mov.writeInt32BE(v, tkhd + k * 4)); writeFileSync(at('b.mov'), mov);   // rotation, the way phones record it
	for (const name of ['a.mkv', 'b.mov']) {
		const data = readFileSync(at(name)), id = await send(name, data); await work(); const n = N.seen(id, ana); assert.equal(V.videoState(n), 'fila'); await step(true); assert.deepEqual(errors(), []); assert.equal(V.videoState(n), 'pronto');
		const p = await V.probe(V.videoFile(n)) as unknown as { streams: { codec_name: string; width: number; height: number; side_data_list?: { rotation?: number }[] }[] }, v = p.streams[0]; assert.equal(V.plan(p as never, 'x.mp4'), null); assert.deepEqual(readFileSync(N.pathOf(id)), data);
		if (name === 'b.mov') assert.ok(v.height > v.width || v.side_data_list?.some((s) => Math.abs(s.rotation ?? 0) === 90), 'o vídeo em pé tem de continuar em pé');
		M.pruneCache(); assert.ok(existsSync(V.videoFile(n))); run('DELETE FROM node WHERE id = ?', id); M.pruneCache(); assert.ok(!existsSync(V.videoFile(n)));
	}
});

test('proper names: apply to the whole folder and go into the prompt', async () => {
	const g = N.createFolder(f, 'Com nomes', false, ana), sub = N.createFolder(g, 'cap 1', false, ana); M.saveMeta(g, { names: '結衣 = Yui\nsem par\n蓮＝Ren\n凪 =' }, true); M.saveMeta(sub, { names: '蓮 = Len' }, true);
	const names = Q.namesFor(sub, ana); assert.deepEqual([...names], [['結衣', 'Yui'], ['蓮', 'Len']]);
	await T.translateText('結衣が来た。', 'pt', names); const sent = asked.at(-1)!.messages[0].content; assert.match(sent, /結衣 = Yui/); assert.doesNotMatch(sent, /Len/);
	const n = asked.length; await T.translateText('結衣が来た。', 'pt', new Map([['結衣', 'Yui'], ['凪', 'Nagi']])); assert.equal(asked.length, n, 'nome que não está na frase não refaz a tradução');
	await T.translateText('結衣が来た。', 'pt', new Map([['結衣', 'Yuí']])); assert.equal(asked.length, n + 1); assert.ok(asked.every((a) => !a.messages[0].images));
});

test('PDF: pages and Japanese text without OCR', { skip: spawnSync(PYTHON, ['-c', 'import pypdfium2']).status !== 0 && 'pypdfium2 not found' }, async () => {
	const file = join(root, 'a.pdf');
	const made = spawnSync(PYTHON, ['-c', `import sys
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
pdfmetrics.registerFont(UnicodeCIDFont('HeiseiMin-W3'))
c=canvas.Canvas(sys.argv[1]);c.setTitle('Manual')
c.setFont('HeiseiMin-W3',20);c.drawString(80,700,'\\u96e8\\u306e\\u505c\\u7559\\u6240');c.showPage();c.drawString(80,700,'fim');c.save()`, file]);
	assert.equal(made.status, 0, made.stderr.toString());
	const id = await send('a.pdf', readFileSync(file)); await work(); assert.deepEqual(errors(), []);
	const n = N.seen(id, ana); assert.equal(await M.pageCount(n), 2); assert.equal(Q.detail(id, ana).meta.title, 'Manual');
	const b = await T.translatePage(await M.pageFile(n, 1), 'pdf1', 'pt', { file: N.pathOf(id), n: 1 });
	assert.equal(b[0].parts[0].ja, '雨の停留所'); assert.equal(b[0].parts[0].tr, 'tr:雨の停留所'); assert.ok(b[0].box[1] > 0.1 && b[0].box[1] < 0.2);
});

test('translation: each sentence marks the part of the column it covers', () => {
	const r = T.sentences([{ text: '猫がいる。犬も', box: [0.8, 0, 0.9, 0.7] }, { text: 'いる。', box: [0.6, 0, 0.7, 0.3] }]), near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a}`));
	assert.deepEqual(r.map((p) => p.ja), ['猫がいる。', '犬もいる。']); near(r[0].areas[0], [0.8, 0, 0.9, 0.5]); near(r[1].areas[0], [0.8, 0.5, 0.9, 0.7]); near(r[1].areas[1], [0.6, 0, 0.7, 0.3]);
	assert.deepEqual(T.sentences([{ text: '「行く？」と言った', box: [0, 0, 1, 0.1] }]).map((p) => p.ja), ['「行く？」', 'と言った']);
	assert.deepEqual(T.sentences([{ text: '雨の停留所', box: [0, 0, 1, 0.1] }]).length, 1);
});

test('translation: identical requests become one and are cached', async () => {
	const before = asked.length; const r = await Promise.all([1, 2, 3].map(() => T.translateText('猫がいる。', 'pt')));
	assert.deepEqual(r, Array(3).fill('tr:猫がいる。')); await T.translateText('猫がいる。', 'pt'); assert.equal(asked.length, before + 1); assert.match(asked.at(-1)!.messages[0].content, /Japanese \(ja\) to Portuguese/);
});

test('the band color always has enough contrast', () => { for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) { const c = M.readable(r, g, b), [x, y, z] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)), L = 0.2126 * x + 0.7152 * y + 0.0722 * z + 0.05; assert.ok((M.lightText(c) ? 1.05 / L : L / 0.0656) >= 4.4, c); } });

test('the backup is a sound database', async () => {
	backup(); backup(); const { DatabaseSync } = await import('node:sqlite'), d = new DatabaseSync(join(root, 'data/backup/storage.db'), { readOnly: true });
	assert.equal(d.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok'); assert.ok(Number(d.prepare('SELECT count(*) AS n FROM node').get()!.n) > 5); d.close();
});

test('compacting: only unseen JPEGs, and opening brings back the very same file', { skip: spawnSync('cjxl', ['--version']).error && 'cjxl not found' }, async () => {
	const C = await import('../src/lib/server/compact.ts'), noise = await sharp({ create: { width: 700, height: 500, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg({ quality: 90 }).toBuffer();
	const old = await send('antiga.jpg', noise), recent = await send('recente.jpg', noise), png = await send('antiga.png', await sharp(noise).png().toBuffer()), fake = await send('falsa.jpg', await sharp(noise).png().toBuffer()); await work();
	const long = Date.now() - 40 * 86_400_000; run('UPDATE node SET created_at = ?, seen_at = NULL WHERE id IN (?, ?, ?)', long, old, png, fake);
	const before = N.seen(old, ana), path = N.pathOf(old); C.queueUnseen(); while (await step(true)); assert.deepEqual(errors(), []);
	const small = N.seen(old, ana); assert.ok(small.packed! > 0 && small.packed! < noise.length * 0.95); assert.equal(small.size, noise.length); assert.ok(!existsSync(path) && existsSync(path + N.PACKED)); assert.equal(C.compacted().n, 1);
	assert.equal(N.seen(recent, ana).packed, null); assert.equal(N.seen(png, ana).packed, null); assert.equal(N.seen(fake, ana).packed, 0); assert.ok(existsSync(N.pathOf(fake)));
	const { scan } = await import('../src/lib/server/scan.ts'); await scan(); assert.equal(N.seen(old, ana).packed, small.packed); assert.equal(N.seen(old, ana).mtime_ms, before.mtime_ms);
	const [p] = await Promise.all([C.original(old), C.original(old)]); assert.equal(p, path); assert.ok(readFileSync(p).equals(noise)); assert.ok(!existsSync(path + N.PACKED));
	const back = N.seen(old, ana); assert.equal(back.packed, null); assert.equal(back.mtime_ms, before.mtime_ms); assert.ok(back.seen_at! > long);
	C.queueUnseen(); assert.equal(get<{ n: number }>("SELECT count(*) AS n FROM job WHERE kind = 'pack'")!.n, 0);   // just seen: the count starts over
	assert.deepEqual(readdirSync(join(LIBRARY, '.tmp')).filter((x) => /^[co]-/.test(x)), []);
});
