import './setup.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';

const auth = await import('../src/lib/server/auth.ts'), N = await import('../src/lib/server/nodes.ts'), Q = await import('../src/lib/server/queries.ts');
const { all, get, run } = await import('../src/lib/server/db.ts'), { scan, report } = await import('../src/lib/server/scan.ts'), up = await import('../src/lib/server/uploads.ts');
const { LIBRARY } = await import('../src/lib/server/config.ts'), J = await import('../src/lib/server/jobs.ts');
const { missing, volumeOf } = await import('../src/lib/text.ts');
const L = (...p: string[]) => join(LIBRARY, ...p);
await auth.provision('ana', true, true); await auth.provision('bia', false, true);
const [ana, bia] = auth.users();
const send = async (name: string, data: string, parentId: number, u = ana, extract = false) => { const s = up.start({ name, size: Buffer.byteLength(data), parentId, extract }, u); return (await up.append(s.id, 0, Readable.from([Buffer.from(data)]), u)).nodeId!; };
const status = (n: number) => (e: Error) => (e as unknown as { status: number }).status === n;
const names = (l: { name: string }[]) => l.map((x) => x.name);

test('files only go inside a folder of their owner', async () => {
	const home = N.homeOf(ana).id, f = N.createFolder(home, 'Fotos', false, ana);
	assert.throws(() => up.start({ name: 'a.jpg', size: 1, parentId: home }, ana), status(422));
	assert.throws(() => up.start({ name: 'a.jpg', size: 1, parentId: 1 }, ana), status(404));
	assert.throws(() => up.start({ name: 'a.jpg', size: 1, parentId: f }, bia), status(403));
	assert.throws(() => N.createFolder(home, 'fótos', false, ana), status(409));
	const a = await send('a.txt', 'um', f), b = await send('a.txt', 'dois', f);
	assert.deepEqual(names(Q.children(f, ana)), ['a (2).txt', 'a.txt']);
	assert.equal(readFileSync(N.pathOf(a), 'utf8') + readFileSync(N.pathOf(b), 'utf8'), 'umdois');
	assert.throws(() => N.move([a], home, ana), status(422));
	for (const bad of ['../../x', '/etc/x', '..\\x', '.oculto', 'a\u0000b', 'CON|?.txt']) { const id = await send(bad, 'x', f); assert.equal(join(N.pathOf(id), '..'), L('ana', 'Fotos')); }
	assert.throws(() => N.createFolder(f, '..', false, ana), status(422));
});

test('a private folder disappears for others, with everything inside', async () => {
	const home = N.homeOf(ana).id, d = N.createFolder(home, 'Documentos', false, ana), s = N.createFolder(d, 'Notas', false, ana), x = await send('contrato.txt', 'x', s), open = N.createFolder(home, 'Aberta', false, ana);
	assert.equal(N.seen(x, bia).id, x);
	N.setPrivate(d, true, ana);
	for (const id of [d, s, x]) { assert.throws(() => N.seen(id, bia), status(404)); assert.equal(N.seen(id, ana).id, id); }
	assert.equal(Q.search('contrato', bia).length, 0); assert.equal(Q.search('contrato', ana).length, 1);
	assert.ok(!names(Q.shelves(bia, false)).includes('Documentos'));
	assert.throws(() => N.setPrivate(d, false, bia), status(404));
	assert.throws(() => N.setPrivate(open, true, bia), status(403));
	const r = N.move([x], open, ana); assert.deepEqual(r.opened, ['todas as contas']); assert.equal(N.seen(x, bia).id, x);
	N.move([x], s, ana); assert.throws(() => N.seen(x, bia), status(404));
	N.setPrivate(s, true, ana); N.setPrivate(d, false, ana);
	assert.equal(N.seen(d, bia).id, d); assert.throws(() => N.seen(x, bia), status(404));
	assert.equal(Q.children(d, bia).length, 0); assert.equal(Q.cards('n.id = :id', { id: d }, bia)[0].info, '0 itens');
	assert.throws(() => N.move([d], s, ana), status(422));
});

test('covers never come from a private subfolder', () => {
	const home = N.homeOf(ana).id, a = N.createFolder(home, 'Album', false, ana), p = N.createFolder(a, 'Secreta', true, ana);
	writeFileSync(join(N.pathOf(p), 'z.png'), ''); const img = N.register(p, 'z.png', false, N.statKey(join(N.pathOf(p), 'z.png')));
	run('UPDATE node SET width = 10, height = 10, color = ? WHERE id = ?', '#000000', img);
	Q.setCover(a, img, ana);
	for (const u of [ana, bia]) assert.equal(Q.cards('n.id = :id', { id: a }, u)[0].cover, '');
});

test('trash: only the owner sees it, restoring never overwrites, and deleting clears the disk', async () => {
	const home = N.homeOf(ana).id, f = N.createFolder(home, 'Lixo', false, ana), a = await send('a.txt', 'velho', f);
	assert.throws(() => N.trash([a], bia), status(403));
	N.trash([a], ana); assert.throws(() => N.seen(a, ana), status(404)); assert.ok(existsSync(N.pathOf(a)));
	const b = await send('a.txt', 'novo', f);
	assert.throws(() => N.restore(a, bia), status(404));
	N.restore(a, ana); assert.equal(N.seen(a, ana).name, 'a (2).txt'); assert.equal(readFileSync(N.pathOf(a), 'utf8'), 'velho'); assert.equal(readFileSync(N.pathOf(b), 'utf8'), 'novo');
	N.trash([a], ana); N.trash([f], ana);
	assert.throws(() => N.restore(a, ana), status(409));
	assert.equal(Q.trashList(ana).length, 2); assert.equal(Q.trashList(bia).length, 0);
	const path = N.pathOf(f); N.purge(f, ana); assert.ok(!existsSync(path)); assert.equal(get('SELECT 1 FROM node WHERE id = ?', b), undefined);
	const other = N.createFolder(home, 'Outra', false, ana); N.restore(a, ana, other); assert.equal(N.seen(a, bia).parent_id, other);
});

test('deleting a folder takes everything inside; undo brings it all back, purging leaves nothing', async () => {
	const f = N.createFolder(N.homeOf(ana).id, 'Cheia', false, ana), sub = N.createFolder(f, 'Sub', false, ana), x = await send('x.txt', 'x', f), y = await send('y.txt', 'y', sub), all4 = [f, sub, x, y];
	N.trash([f], ana); for (const id of all4) assert.throws(() => N.seen(id, ana), status(404)); assert.ok(!existsSync(L('ana', 'Cheia'))); assert.equal(Q.trashList(ana).filter((t) => all4.includes(t.id)).length, 1);
	N.restore(f, ana); for (const id of all4) N.seen(id, ana); assert.equal(readFileSync(L('ana', 'Cheia', 'Sub', 'y.txt'), 'utf8'), 'y');
	N.trash([f], ana); const path = N.pathOf(f); N.purge(f, ana); assert.ok(!existsSync(path)); for (const id of all4) assert.equal(get('SELECT 1 FROM node WHERE id = ?', id), undefined);
});

test('chunked upload: resumes at the right offset and rejects excess', async () => {
	const f = N.createFolder(N.homeOf(ana).id, 'Partes', false, ana), s = up.start({ name: 'v.bin', size: 6, parentId: f }, ana), put = (o: number, d: string, u = ana) => up.append(s.id, o, Readable.from([Buffer.from(d)]), u);
	assert.equal((await put(0, 'abc')).received, 3);
	assert.deepEqual(await put(0, 'abc'), { received: 3, conflict: true });
	await assert.rejects(put(3, 'def', bia), status(404));
	await assert.rejects(put(3, 'defg'), status(422)); assert.equal(up.status(s.id, ana).received, 3);
	assert.equal(up.pending(ana).length, 1); assert.equal(up.pending(bia).length, 0);
	const r = await put(3, 'def'); assert.equal(readFileSync(N.pathOf(r.nodeId!), 'utf8'), 'abcdef'); assert.equal(up.pending(ana).length, 0);
	const z = up.start({ name: 'vazio.txt', size: 0, parentId: f }, ana); assert.ok((await up.append(z.id, 0, null, ana)).nodeId);
});

test('scan: finds new files, follows moved ones and deletes nothing if the disk disappears', async () => {
	mkdirSync(L('ana', 'Livros', 'Japão'), { recursive: true }); writeFileSync(L('ana', 'Livros', 'a.txt'), 'a'); writeFileSync(L('ana', 'solto.txt'), 's'); mkdirSync(L('zeca'));
	await scan();
	assert.ok(report.notes.some((n) => n.includes('solto.txt'))); assert.ok(report.notes.some((n) => n.startsWith('zeca')));
	const a = Q.search('a.txt', ana).find((x) => x.place === 'Livros')!.id, jp = Q.search('japao', ana)[0].id;
	assert.equal(Q.search('solto', ana).length, 0);
	Q.setTags(a, ['Romance']); N.reindex(a); N.reindex(jp);
	mkdirSync(L('bia', 'Dela')); renameSync(L('ana', 'Livros', 'a.txt'), L('bia', 'Dela', 'b.txt')); renameSync(L('ana', 'Livros', 'Japão'), L('ana', 'Fotos', 'Japão'));
	await scan(); await scan();
	assert.equal(N.seen(a, bia).owner_id, bia.id); assert.equal(N.seen(a, ana).name, 'b.txt'); assert.equal(Q.search('romance', bia)[0].id, a);
	assert.equal(N.pathOf(jp), L('ana', 'Fotos', 'Japão'));
	unlinkSync(L('bia', 'Dela', 'b.txt')); await scan(); assert.throws(() => N.seen(a, bia), status(404)); assert.ok(get('SELECT 1 FROM metadata WHERE node_id = ?', a) ?? get('SELECT 1 FROM node_tag WHERE node_id = ?', a));
	const before = all<{ n: number }>('SELECT count(*) AS n FROM node WHERE missing_at IS NULL')[0].n;
	renameSync(L('.storage-root'), L('.fora')); const keep = L('ana'); renameSync(keep, L('.ana')); await scan();
	assert.equal(report.ready, false); assert.equal(all<{ n: number }>('SELECT count(*) AS n FROM node WHERE missing_at IS NULL')[0].n, before);
	assert.throws(() => up.start({ name: 'a', size: 1, parentId: jp }, ana), status(503));
	renameSync(L('.ana'), keep); renameSync(L('.fora'), L('.storage-root')); rmSync(L('zeca'), { recursive: true });
});

test('renaming keeps the extension and does not overwrite', async () => {
	const f = N.createFolder(N.homeOf(ana).id, 'Nomes', false, ana), a = await send('a.txt', '1', f), b = await send('b.txt', '2', f);
	N.rename(a, 'Capítulo 1', ana); assert.equal(N.seen(a, ana).name, 'Capítulo 1.txt');
	assert.throws(() => N.rename(b, 'Capítulo 1.txt', ana), status(409));
	N.rename(a, 'CAPÍTULO 1.txt', ana); assert.equal(Q.search('capitulo', ana)[0].name, 'CAPÍTULO 1.txt');
	assert.throws(() => N.rename(a, 'x.txt', bia), status(403));
});

test('login: wrong password, attempt limit, sessions ended on password change', async () => {
	const pw = await auth.provision('caio', false, true), t = await auth.login('Caio', pw, '1.1.1.1'), u = auth.userOf(t)!;
	assert.equal(u.name, 'caio'); assert.equal(auth.userOf('nada'), undefined);
	const t2 = await auth.login('caio', pw, '1.1.1.1');
	await auth.changePassword(u, pw, 'uma senha comprida', t); assert.ok(auth.userOf(t)); assert.equal(auth.userOf(t2), undefined);
	await Promise.all(Array.from({ length: 10 }, () => assert.rejects(auth.login('caio', 'x', '2.2.2.2'), status(401))));
	await assert.rejects(auth.login('caio', 'uma senha comprida', '2.2.2.2'), status(429));
	auth.setDisabled(u.id, true); assert.equal(auth.userOf(t), undefined); await assert.rejects(auth.login('caio', 'uma senha comprida', '3.3.3.3'), status(401));
});

test('several items: one failure does not lose the others', async () => {
	const home = N.homeOf(ana).id, f = N.createFolder(home, 'Lote', false, ana), g = N.createFolder(home, 'Lote destino', false, ana), a = await send('a.txt', '1', f), b = await send('b.txt', '2', f), c = await send('c.txt', '3', f);
	// invalid request: nothing changes
	for (const fn of [() => N.trash([a, 999999], ana), () => N.move([a, 999999], g, ana)]) { assert.throws(fn, status(404)); assert.ok(existsSync(L('ana', 'Lote', 'a.txt'))); assert.equal(N.seen(a, ana).parent_id, f); }
	// the disk fails on the second: the first stays correctly saved, in the database and on disk
	unlinkSync(N.pathOf(b)); assert.throws(() => N.trash([a, b, c], ana));
	assert.ok(Q.trashList(ana).some((t) => t.id === a)); assert.ok(existsSync(N.pathOf(a))); assert.equal(N.seen(c, ana).parent_id, f);
	N.restore(a, ana); assert.equal(readFileSync(N.pathOf(a), 'utf8'), '1');
	assert.throws(() => N.move([a, b, c], g, ana)); assert.equal(N.pathOf(a), L('ana', 'Lote destino', 'a.txt')); assert.ok(existsSync(N.pathOf(a))); assert.ok(existsSync(N.pathOf(c)));
});

test('names: a dot in the middle is not an extension, and nothing is cut', async () => {
	for (const s of ['Dr. Stone Artbook Collection 2020', 'Vol. 1 - O começo de uma longa viagem', 'Cap. 12 A grande batalha.jpg']) assert.equal(N.cleanName(s), s);
	const long = N.cleanName('あ'.repeat(200) + '.jpg'); assert.ok(Buffer.byteLength(long) <= 244 && long.endsWith('あ.jpg'));
	assert.equal(N.numbered('Vol. 1', 2, true), 'Vol. 1 (2)'); assert.equal(N.numbered('Dr.Stone', 2, true), 'Dr.Stone (2)'); assert.equal(N.numbered('a.jpg', 2, false), 'a (2).jpg');
	const f = N.createFolder(N.homeOf(ana).id, 'Sr. Nomes', false, ana), id = await send('Vol. 1 texto', 'x', f); assert.equal(Q.detail(id, ana).node.title, 'Vol. 1 texto');
});

test('renaming changes the displayed name, but respects a chosen title', () => {
	const home = N.homeOf(ana).id, a = N.createFolder(home, 'Antigo', false, ana), b = N.createFolder(home, 'Outro nome', false, ana), title = (id: number) => Q.detail(id, ana).node.title;
	run('INSERT INTO metadata (node_id, title) VALUES (?, ?), (?, ?)', a, 'Antigo', b, 'Título escolhido');
	N.rename(a, 'Novo', ana); N.rename(b, 'Mais outro', ana); assert.equal(title(a), 'Novo'); assert.equal(title(b), 'Título escolhido');
});

test('the scan does not tell the admin the name of a private folder', async () => {
	const home = N.homeOf(ana).id; for (const [n, p] of [['Sigilo', true], ['Pública', false]] as const) { N.createFolder(home, n, p, ana); writeFileSync(L('ana', n, 'laudo\ufffd.txt'), 'x'); }
	await scan(); assert.ok(!report.notes.some((n) => n.includes('Sigilo'))); assert.ok(report.notes.some((n) => n.startsWith('ana:') && n.includes('privada'))); assert.ok(report.notes.some((n) => n.startsWith('Pública/')));
});

test('nightly cleanup: deletes only what is past its term', async () => {
	const DAY = 86_400_000, now = Date.now(), f = N.createFolder(N.homeOf(ana).id, 'Prazo', false, ana), ids = []; for (const n of ['velho', 'novo', 'sumido', 'sumido novo']) ids.push(await send(n, n, f));
	const [old, fresh, gone, away] = ids; N.trash([old, fresh], ana); const paths = [N.pathOf(old), N.pathOf(fresh)];
	run('UPDATE node SET trashed_at = ? WHERE id = ?', now - 31 * DAY, old); run('UPDATE node SET trashed_at = ? WHERE id = ?', now - 29 * DAY, fresh);
	run('UPDATE node SET missing_at = ? WHERE id = ?', now - 31 * DAY, gone); run('UPDATE node SET missing_at = ? WHERE id = ?', now - 29 * DAY, away);
	const u1 = up.start({ name: 'x', size: 5, parentId: f }, ana).id, u2 = up.start({ name: 'y', size: 5, parentId: f }, ana).id; run('UPDATE upload SET created_at = ? WHERE id = ?', now - 8 * DAY, u1);
	run('INSERT INTO translation VALUES (?, ?, ?), (?, ?, ?)', 'velha', '""', now - 91 * DAY, 'nova', '""', now - 89 * DAY);
	J.nightly();
	const left = (id: number) => !!get('SELECT 1 FROM node WHERE id = ?', id); assert.deepEqual([old, fresh, gone, away].map(left), [false, true, false, true]); assert.deepEqual(paths.map((p) => existsSync(p)), [false, true]);
	assert.ok(!up.pending(ana).some((p) => p.id === u1)); assert.ok(up.pending(ana).some((p) => p.id === u2)); up.cancel(u2, ana);
	assert.deepEqual(all<{ key: string }>('SELECT key FROM translation').map((t) => t.key), ['nova']);
});

test('an upload idle for over an hour does not hold space', () => {
	const f = N.createFolder(N.homeOf(ana).id, 'Espaço', false, ana), big = up.start({ name: 'g.bin', size: N.freeBytes() - 1e8, parentId: f }, ana).id, small = () => up.start({ name: 'p.bin', size: 5e8, parentId: f }, ana).id;
	assert.throws(small, status(507)); run('UPDATE upload SET created_at = ? WHERE id = ?', Date.now() - 2 * 3_600_000, big); up.cancel(small(), ana); up.cancel(big, ana);
});

test('queue: a job that stopped the site 3 times becomes a failure', async () => {
	const f = N.createFolder(N.homeOf(ana).id, 'Fila', false, ana), a = await send('a.txt', '1', f), b = await send('b.txt', '2', f);
	run("INSERT INTO job (kind, node_id, status, attempts) VALUES ('process', ?, 'running', 3), ('process', ?, 'running', 2)", a, b); J.resume();
	assert.equal(get<{ status: string }>('SELECT status FROM job WHERE node_id = ?', a)!.status, 'failed'); assert.equal(get<{ status: string }>('SELECT status FROM job WHERE node_id = ?', b)!.status, 'pending');
});

test('shared private folder: only guests see it, and they can only see', async () => {
	await auth.provision('davi', false, true); const caio = auth.users().find((u) => u.name === 'davi')!, home = N.homeOf(ana).id;
	const out = N.createFolder(home, 'Cofre', true, ana), a = N.createFolder(out, 'Dividida', true, ana), secret = N.createFolder(a, 'Mais privada', true, ana), x = await send('contrato.txt', '1', a), y = await send('diario.txt', '2', secret);
	const sees = (id: number, u: typeof ana) => { try { N.seen(id, u); return true; } catch { return false; } };
	N.setPrivate(a, true, ana, ['bia']);
	assert.deepEqual([out, a, secret, x, y].map((i) => sees(i, bia)), [false, true, false, true, false]); assert.ok([out, a, secret, x, y].every((i) => sees(i, ana) && !sees(i, caio)));
	// reachable through the list and the search, and the rest does not even show in the count
	assert.ok(Q.shelves(bia, false).some((s) => s.id === a)); assert.ok(!Q.shelves(caio, false).some((s) => s.id === a)); assert.equal(Q.shelves(ana, true).filter((s) => s.id === a).length, 0);
	assert.equal(Q.children(a, bia).length, 1); assert.ok(Q.search('contrato', bia).length === 1 && !Q.search('contrato', caio).length && !Q.search('diario', bia).length);
	assert.deepEqual(Q.detail(a, ana).node.guests, ['bia']); assert.deepEqual(Q.detail(a, bia).node.guests, []); assert.deepEqual(Q.detail(a, bia).trail.map((t) => t.name), ['Dividida']);
	// guests change nothing
	for (const fn of [() => N.rename(a, 'z', bia), () => N.trash([x], bia), () => N.setPrivate(a, false, bia), () => N.createFolder(a, 'z', false, bia), () => up.start({ name: 'z', size: 1, parentId: a }, bia), () => N.move([x], N.homeOf(bia).id, bia)]) assert.throws(fn, status(403));
	// cover: a more private photo does not become the cover of the shared folder
	run("UPDATE node SET media = 'image', width = 10, height = 10, color = '#000000' WHERE id = ?", y); run("UPDATE node SET media = 'gallery', cover_node_id = ? WHERE id = ?", y, a);
	assert.equal(Q.detail(a, bia).node.cover, ''); assert.equal(Q.detail(a, ana).node.cover, ''); run('UPDATE node SET media = NULL WHERE id = ?', a);
	// moving reports who can now see it, and a scan changes nothing
	assert.deepEqual(N.move([y], a, ana).opened, ['bia']); assert.ok(sees(y, bia)); assert.deepEqual(N.move([y], secret, ana).opened, []); assert.ok(!sees(y, bia)); await scan(); assert.ok(sees(x, bia) && !sees(y, bia));
	// the trash hides it from everyone; restoring shares it again
	N.trash([a], ana); assert.ok(!sees(x, bia)); N.restore(a, ana); assert.ok(sees(x, bia));
	// removing an invite takes effect at once, and opening then closing again does not bring old guests back
	N.setPrivate(a, true, ana); assert.ok(!sees(x, bia)); N.setPrivate(a, true, ana, ['bia', 'davi']); assert.ok(sees(x, caio)); N.setPrivate(a, false, ana); N.setPrivate(a, true, ana); assert.ok(!sees(x, bia) && !sees(x, caio));
	assert.throws(() => N.setPrivate(a, true, ana, ['ninguem']), status(422)); assert.throws(() => N.setPrivate(a, true, ana, ['ana']), status(422)); assert.ok(!sees(x, bia));
});

test('volume numbers and missing volumes', () => {
	for (const [name, n] of [['Bookworm - Volume 03.epub', 3], ['本好きの下剋上 第三部 2巻.epub', 2], ['よつばと！ 第１２巻.cbz', 12], ['Yotsuba&! v05 (2009) (Digital).cbz', 5], ['Spice and Wolf, Vol. 7.5.epub', 7.5], ['86 - Eighty-Six Vol 1.epub', 1], ['BABY BLUE 上.epub', 1], ['20th Century Boys 01.cbz', 1], ['Berserk (2003).cbz', null], ['Artbook Collection 2020.zip', null]] as const) assert.equal(volumeOf(name), n, name);
	assert.equal(missing([1, 3, 4, 7.5], 10), '2, 5 a 10'); assert.equal(missing([2], null), '1'); assert.equal(missing([1, 4], null), '2, 3'); assert.equal(missing([], null), ''); assert.equal(missing([1, 2], 2), '');
});

test('series: an image subfolder becomes a volume, with order, missing ones and where to continue', async () => {
	const s = N.createFolder(N.homeOf(ana).id, 'Série', false, ana), pic = (id: number) => run("UPDATE node SET width = 10, height = 14, color = '#000000' WHERE id = ?", id);
	const v10 = await send('Obra 10.epub', 'x', s), v2 = N.createFolder(s, 'Vol 2', false, ana), p2 = await send('1.png', 'x', v2), extra = await send('notas.txt', 'x', s), empty = N.createFolder(s, 'rascunhos', false, ana); pic(p2);
	assert.throws(() => N.setType(v10, 'manga', ana), status(422)); assert.throws(() => N.setType(s, 'x', ana), status(422)); assert.throws(() => N.setType(s, 'manga', bia), status(403));
	N.setType(s, 'manga', ana); const media = (id: number) => N.seen(id, ana).media; assert.equal(media(v2), 'gallery'); assert.equal(media(empty), null);
	Q.editMeta(s, { author: 'Azuma, 田中', tags: ['Comédia'], volumes: 11, status: 'andamento' }, ana);
	let v = Q.volumes(s, 11, ana); assert.deepEqual(v.list.map((c) => [c.id, c.num, c.title]), [[v2, 2, 'Volume 2'], [v10, 10, 'Volume 10']]); assert.deepEqual(v.others.map((c) => c.id).sort(), [extra, empty].sort()); assert.equal(v.missing, '1, 3 a 9, 11');
	const c = Q.detail(s, ana).node; assert.equal(c.kind, 'serie'); assert.equal(c.info, '2 volumes'); assert.ok(c.cover.startsWith(`/thumb/${p2}?`));
	assert.deepEqual(v.next, { href: `/ler/${v2}`, label: 'Começar pelo volume 2' }); Q.saveProgress(v2, '1', 0.5, ana); assert.equal(Q.volumes(s, 11, ana).next!.label, 'Continuar no volume 2');
	Q.saveProgress(v2, '1', 1, ana); v = Q.volumes(s, 11, ana); assert.deepEqual([v.read, v.next!.href, v.list[0].info], [1, `/livro/${v10}`, 'Lido']); Q.saveProgress(v10, 'x', 1, ana); assert.equal(Q.volumes(s, 11, ana).next, undefined); assert.equal(Q.volumes(s, 11, bia).read, 0);
	// volumes show the series data; fixing the number changes the order; a folder moved into the series becomes a volume too
	assert.equal(Q.detail(v2, ana).base?.meta.author, 'Azuma, 田中'); Q.editMeta(v10, { seriesIndex: 1 }, ana); assert.equal(Q.volumes(s, 11, ana).list[0].id, v10);
	const v3 = N.createFolder(N.homeOf(ana).id, 'Vol 3', false, ana); await send('1.png', 'x', v3); assert.equal(media(v3), null); N.move([v3], s, ana); assert.equal(media(v3), 'gallery');
	// a private volume is neither cover nor counted for others
	N.setPrivate(v2, true, ana); assert.equal(Q.detail(s, bia).node.cover, ''); assert.deepEqual(Q.volumes(s, null, bia).list.map((x) => x.id), [v10, v3]);
});

test('artist: gathers works by name or handle, without repeating volumes or showing private ones', async () => {
	const g = N.createFolder(N.homeOf(ana).id, 'Artes', false, ana), a = await send('a.png', 'x', g), b = await send('b.png', 'x', g), hid = N.createFolder(g, 'Só minhas', true, ana), h = await send('h.png', 'x', hid), s = N.createFolder(g, 'Mangá dele', false, ana), v = await send('v 1.epub', 'x', s); N.setType(s, 'manga', ana);
	for (const i of [a, h]) Q.editMeta(i, { author: 'Yuu, Outra', handle: ' yuu_art ', link: 'x.com/yuu_art/status/1', published: '2024-05-31' }, ana); Q.editMeta(b, { author: 'Yuuki' }, ana); Q.editMeta(s, { artist: 'YUU' }, ana); Q.editMeta(v, { author: 'Yuu' }, ana);
	const ids = (who: string, u = ana) => Q.byArtist(who, u).works.map((c) => c.id).sort((x, y) => x - y); assert.deepEqual(ids('yuu'), [a, h, s]); assert.deepEqual(ids('Yuu', bia), [a, s]); assert.deepEqual(ids('@Yuu_art'), [a, h]); assert.deepEqual(Q.byArtist('Yuu', ana).handles, ['@yuu_art']); assert.deepEqual(ids(' '), []);
	assert.equal(Q.detail(a, ana).meta.link, 'https://x.com/yuu_art/status/1'); assert.ok(Q.search('yuu_art', bia).some((c) => c.id === a));
	for (const link of ['javascript:alert(1)', 'data:text/html,x', 'https://']) assert.throws(() => Q.editMeta(a, { link }, ana), status(422), link); assert.throws(() => Q.editMeta(a, { volumes: 1.5 }, ana), status(422)); assert.throws(() => Q.editMeta(a, { author: 'z' }, bia), status(403));
	// in batch: adds tags and does not erase what was not sent
	Q.editMeta(a, { tags: ['céu'] }, ana); Q.editMeta(a, { event: 'C104', tags: ['Chuva'] }, ana, true); const m = Q.detail(a, ana).meta; assert.deepEqual([m.tags, m.event, m.author], [['chuva', 'céu'], 'C104', 'Yuu, Outra']); Q.editMeta(a, { link: '' }, ana); assert.equal(Q.detail(a, ana).meta.link, '');
});

test('order by hand: applies everywhere, survives renaming, and can go back to names', async () => {
	const f = N.createFolder(N.homeOf(ana).id, 'Ordem', false, ana), [a, b, c] = [await send('a.txt', '1', f), await send('b.txt', '2', f), await send('c.txt', '3', f)], sub = N.createFolder(f, 'Zeta', false, ana);
	const now = () => names(Q.children(f, ana));
	assert.deepEqual(now(), ['Zeta', 'a.txt', 'b.txt', 'c.txt']);
	N.setOrder(f, [c, sub, a], ana); assert.deepEqual(now(), ['c.txt', 'Zeta', 'a.txt', 'b.txt']);
	assert.deepEqual(names(Q.toOrder(f, ana)), now());
	N.rename(c, 'z.txt', ana); await send('aa.txt', '4', f); assert.deepEqual(now(), ['z.txt', 'Zeta', 'a.txt', 'aa.txt', 'b.txt']);
	N.trash([c], ana); N.restore(c, ana); assert.equal(now()[0], 'z.txt');
	renameSync(N.pathOf(a), L('ana', 'Ordem', 'bb.txt')); await scan(); assert.deepEqual(now(), ['z.txt', 'Zeta', 'bb.txt', 'aa.txt', 'b.txt']);   // renamed outside the site
	assert.throws(() => N.setOrder(f, [a], bia), status(403)); assert.throws(() => N.setOrder(f, [f], ana), status(409)); assert.equal(now()[0], 'z.txt');
	N.setOrder(f, [], ana); assert.deepEqual(now(), ['Zeta', 'aa.txt', 'b.txt', 'bb.txt', 'z.txt']);
	renameSync(N.pathOf(b), L('ana', 'Ordem', 'zz.txt')); await scan(); assert.deepEqual(now(), ['Zeta', 'aa.txt', 'bb.txt', 'z.txt', 'zz.txt']);
});

test('scan: a compacted photo is still the same photo, even with an older database', async () => {
	const f = N.createFolder(N.homeOf(ana).id, 'Compactas', false, ana), id = await send('foto.jpg', 'original', f), p = N.pathOf(id), n = N.seen(id, ana);
	run('DELETE FROM job'); writeFileSync(p + N.PACKED, 'menor'); utimesSync(p + N.PACKED, (n.mtime_ms! + 0.5) / 1000, (n.mtime_ms! + 0.5) / 1000);
	await scan(); assert.equal(N.seen(id, ana).packed, null);   // both on disk: the original wins
	unlinkSync(p); await scan();
	const now = N.seen(id, ana); assert.equal(now.packed, 5); assert.equal(now.size, 8); assert.equal(now.name, 'foto.jpg'); assert.equal(N.pathOf(id), p + N.PACKED); assert.equal(Q.children(f, ana).length, 1);
	assert.equal(get<{ n: number }>("SELECT count(*) AS n FROM job WHERE kind = 'process'")!.n, 0);
	N.rename(id, 'outra.jpg', ana); N.trash([id], ana); N.restore(id, ana); assert.ok(existsSync(L('ana', 'Compactas', 'outra.jpg' + N.PACKED)));
	const twin = await send('outra.jpg', 'x', f); assert.equal(N.seen(twin, ana).name, 'outra (2).jpg');
	rmSync(N.pathOf(id)); writeFileSync(L('ana', 'Compactas', 'outra.jpg'), 'original'); await scan(); assert.equal(N.seen(id, ana).packed, null);
	run('DELETE FROM job');
});
