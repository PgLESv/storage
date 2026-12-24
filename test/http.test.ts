// Tests the built site from the outside. Run "npm run build" first; skipped without build/
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { root } from './setup.ts';

const base = 'http://localhost:4199', built = existsSync('build/index.js');
const { provision } = await import('../src/lib/server/auth.ts');
const { db } = await import('../src/lib/server/db.ts');
let server: ReturnType<typeof spawn> | undefined; after(() => server?.kill());

const as = (cookie: string) => async (path: string, json?: unknown, method = json ? 'POST' : 'GET', headers: Record<string, string> = {}) => {
	const r = await fetch(base + path, { method, redirect: 'manual', headers: { cookie, origin: base, ...(json ? { 'content-type': 'application/json' } : {}), ...headers }, body: json ? JSON.stringify(json) : undefined });
	return { status: r.status, headers: r.headers, text: await r.text() };
};
const enter = (name: string, password: string, origin = base, back = '') => fetch(`${base}/entrar${back}`, { method: 'POST', redirect: 'manual', headers: { origin, accept: 'text/html' }, body: new URLSearchParams({ name, password }) });

test('routes: nothing without login, nothing private for other accounts', { skip: !built && 'run npm run build first' }, async () => {
	const pw = { ana: await provision('ana', false, true), adm: await provision('adm', true, true) };
	const secret = join(root, 'library/ana/Diário'); mkdirSync(secret); writeFileSync(join(secret, 'segredo.txt'), 'x'); writeFileSync(join(secret, 'p.html'), '<script>1</script>');
	db.close();
	server = spawn(process.execPath, ['build'], { env: { ...process.env, PORT: '4199', HOST: '127.0.0.1', ORIGIN: base }, stdio: 'inherit' });
	for (let i = 0; ; i++) { if ((await fetch(`${base}/health`).catch(() => null))?.ok) break; assert.ok(i < 100, 'o site não subiu'); await new Promise((r) => setTimeout(r, 100)); }

	const no = as('');
	assert.equal((await no('/')).headers.get('location'), '/entrar?volta=%2F');
	for (const p of ['/api/folders', '/raw/3', '/thumb/3', '/tela/3']) assert.equal((await no(p)).status, 401, p);
	assert.ok(!(await no('/__data.json')).text.includes('Diário'));
	assert.equal((await enter('ana', pw.ana, 'https://mau.example')).status, 403);
	assert.equal((await enter('ana', pw.ana, base, `?volta=${encodeURIComponent('//mau.example')}`)).headers.get('location'), '/');
	const cookie = async (n: 'ana' | 'adm') => (await enter(n, pw[n])).headers.get('set-cookie')!.split(';')[0], ana = as(await cookie('ana')), adm = as(await cookie('adm'));

	let folder: { id: number } | undefined; for (let i = 0; i < 50 && !folder; i++) { folder = JSON.parse((await ana('/api/folders')).text)[0]; await new Promise((r) => setTimeout(r, 100)); }
	const id = folder!.id, kids = JSON.parse((await ana(`/api/nodes/${id}/children`)).text) as { id: number; name: string }[], file = kids.find((k) => k.name === 'segredo.txt')!.id;
	assert.equal((await adm(`/raw/${file}`)).status, 200);
	assert.equal((await ana(`/api/nodes/${id}`, { isPrivate: true }, 'PATCH')).status, 200);
	for (const p of [`/raw/${file}`, `/thumb/${file}`, `/tela/${file}`, `/api/nodes/${file}`, `/api/nodes/${id}/children`, `/pasta/${id}`, `/ler/${id}`, `/ver/${file}`, `/livro/${file}`]) assert.equal((await adm(p)).status, 404, p);
	for (const [p, b, m] of [[`/api/nodes/${id}`, { name: 'x' }, 'PATCH'], ['/api/nodes/trash', { ids: [id] }], ['/api/nodes/move', { ids: [id] }], ['/api/nodes', { parentId: id, name: 'x' }], ['/api/translate/image', { id: file, to: 'pt' }]] as const) assert.ok([403, 404].includes((await adm(p, b, m)).status), p);
	assert.ok(!(await adm('/busca?q=segredo')).text.includes(`/ver/${file}`)); assert.ok(!(await adm('/?outros')).text.includes('Diário'));
	assert.equal((await ana('/contas')).status, 404); assert.equal((await ana('/api/users', { name: 'zz' })).status, 404);

	// sharing: guests can open it, but not change it
	assert.deepEqual(JSON.parse((await ana('/api/users')).text), ['adm']); assert.equal((await ana(`/api/nodes/${id}`, { isPrivate: true, guests: ['adm'] }, 'PATCH')).status, 200);
	for (const p of [`/raw/${file}`, `/pasta/${id}`, `/ver/${file}`]) assert.equal((await adm(p)).status, 200, p); assert.ok((await adm('/?outros')).text.includes('Diário')); assert.equal((await adm('/api/nodes/trash', { ids: [file] })).status, 403);
	assert.equal((await ana(`/api/nodes/${id}`, { isPrivate: true }, 'PATCH')).status, 200); assert.equal((await adm(`/raw/${file}`)).status, 404);

	// batch details, series and artist page; never someone else's items
	assert.equal((await ana('/api/nodes/meta', { ids: [file], meta: { author: 'Yuu', handle: 'yuu' } })).status, 200); assert.equal((await adm('/api/nodes/meta', { ids: [file], meta: { author: 'x' } })).status, 404); assert.equal((await ana('/api/nodes/meta', { ids: [] })).status, 400);
	assert.ok((await ana('/artista?nome=yuu')).text.includes(`/ver/${file}`)); assert.ok(!(await adm('/artista?nome=yuu')).text.includes(`/ver/${file}`)); assert.equal((await ana(`/api/nodes/${id}`, { type: 'novel' }, 'PATCH')).status, 200); assert.ok((await ana(`/pasta/${id}`)).text.includes('Volumes')); assert.equal((await ana(`/api/nodes/${id}`, { type: '' }, 'PATCH')).status, 200);

	// trash, restore and undoing a move, the way the UI asks for it
	const make = async (name: string) => (JSON.parse((await ana('/api/nodes', { name })).text) as { id: number }).id, x = await make('X'), y = await make('Y'), inX = async () => (JSON.parse((await ana(`/api/nodes/${x}/children`)).text) as unknown[]).length;
	const moved = JSON.parse((await ana('/api/nodes/move', { ids: [y], to: x })).text) as { from: unknown }; assert.equal(await inX(), 1);
	assert.equal((await ana('/api/nodes/move', { back: moved.from })).status, 200); assert.equal(await inX(), 0);
	assert.equal((await ana('/api/nodes/trash', { ids: [x, y] })).status, 200); assert.equal((await ana(`/api/nodes/${x}`)).status, 404);
	assert.equal((await ana('/api/nodes/restore', { ids: [x, y] })).status, 200); assert.equal((await ana(`/api/nodes/${y}`)).status, 200);

	// a form inside an EPUB: same origin, but it cannot send JSON
	assert.equal((await fetch(`${base}/api/nodes/trash`, { method: 'POST', headers: { cookie: await cookie('ana'), origin: base, 'content-type': 'text/plain' }, body: JSON.stringify({ ids: [id] }) })).status, 400);
	const html = await ana(`/raw/${kids.find((k) => k.name === 'p.html')!.id}`);
	assert.equal(html.headers.get('content-type'), 'application/octet-stream'); assert.match(html.headers.get('content-disposition')!, /^attachment/); assert.match(html.headers.get('content-security-policy')!, /sandbox/);
	assert.equal(html.headers.get('cloudflare-cdn-cache-control'), 'no-store');
});
