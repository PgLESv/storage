import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DAY, Fail, LIBRARY } from './config.ts';
import { all, get, run, tx } from './db.ts';
import { libraryReady, sortKey, statKey } from './nodes.ts';

export type User = { id: number; name: string; is_admin: number };
const SESSION = 30 * DAY;
const params = { parallelism: 1, tagLength: 32, memory: 19456, passes: 2 };
const kdf = promisify(argon2) as (alg: string, p: object) => Promise<Buffer>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export async function hashPassword(password: string) {
	const nonce = randomBytes(16);
	const tag = await kdf('argon2id', { ...params, message: password, nonce });
	return `${nonce.toString('hex')}:${tag.toString('hex')}`;
}
async function verify(password: string, stored: string) {
	const [nonce, tag] = stored.split(':').map((h) => Buffer.from(h, 'hex'));
	return timingSafeEqual(await kdf('argon2id', { ...params, message: password, nonce }), tag);
}
const decoy = hashPassword(randomBytes(16).toString('hex'));   // an unknown name takes as long as a wrong password

const failures = new Map<string, { n: number; until: number }>();
export async function login(name: string, password: string, ip: string) {
	const now = Date.now(), f = failures.get(ip);
	if (f && f.until < now) failures.delete(ip);
	else if (f && f.n >= 10) throw new Fail(429, 'Muitas tentativas. Espere 15 minutos.');
	// count before verifying, so parallel attempts cannot slip past the limit
	const count = failures.get(ip) ?? { n: 0, until: 0 };
	count.n++; count.until = now + 15 * 60_000; failures.set(ip, count);
	const u = get<User & { password_hash: string }>('SELECT * FROM user WHERE name = ? AND disabled_at IS NULL', name.trim().toLowerCase());
	const ok = await verify(password.slice(0, 1000), u?.password_hash ?? (await decoy));
	if (!u || !ok) throw new Fail(401, 'Nome ou senha incorretos.');
	failures.delete(ip);
	return newSession(u.id);
}
export function newSession(userId: number) {
	const token = randomBytes(32).toString('base64url');
	run('DELETE FROM session WHERE expires_at < ?', Date.now());
	run('INSERT INTO session VALUES (?, ?, ?)', sha(token), userId, Date.now() + SESSION);
	return token;
}
export function userOf(token: string | undefined): (User & { renewed: boolean }) | undefined {
	if (!token) return;
	const h = sha(token), now = Date.now();
	const s = get<User & { expires_at: number }>(`SELECT u.id, u.name, u.is_admin, s.expires_at FROM session s JOIN user u ON u.id = s.user_id
		WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled_at IS NULL`, h, now);
	if (!s) return;
	const renewed = s.expires_at - now < SESSION - DAY;
	if (renewed) run('UPDATE session SET expires_at = ? WHERE token_hash = ?', now + SESSION, h);
	return { id: s.id, name: s.name, is_admin: s.is_admin, renewed };
}
export const logout = (token: string) => run('DELETE FROM session WHERE token_hash = ?', sha(token));

const strong = (p: string) => { if (p.length < 10) throw new Fail(422, 'A senha precisa ter pelo menos 10 caracteres.'); if (p.length > 1000) throw new Fail(422, 'Senha longa demais.'); };
export async function changePassword(u: User, current: string, next: string, token: string) {
	strong(next);
	const row = get<{ password_hash: string }>('SELECT password_hash FROM user WHERE id = ?', u.id)!;
	if (!(await verify(current.slice(0, 1000), row.password_hash))) throw new Fail(422, 'A senha atual está incorreta.');
	run('UPDATE user SET password_hash = ? WHERE id = ?', await hashPassword(next), u.id);
	run('DELETE FROM session WHERE user_id = ? AND token_hash <> ?', u.id, sha(token));
}

/** Creates the account and its folder on disk, or resets the password if it exists. Returns the temporary password. */
export async function provision(name: string, admin: boolean, mustBeNew: boolean) {
	name = name.trim().toLowerCase();
	if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) throw new Fail(422, 'Use de 1 a 32 letras sem acento, números, hífen ou sublinhado.');
	const password = randomBytes(9).toString('base64url'), hash = await hashPassword(password);
	const old = get<{ id: number }>('SELECT id FROM user WHERE name = ?', name);
	if (old && mustBeNew) throw new Fail(409, 'Já existe uma conta com esse nome.');
	if (old) { resetTo(old.id, hash); return password; }
	if (!libraryReady()) throw new Fail(503, 'O disco dos arquivos não está disponível.');
	tx(() => {
		const id = run('INSERT INTO user (name, password_hash, is_admin) VALUES (?, ?, ?)', name, hash, admin ? 1 : 0).lastInsertRowid;
		const dir = join(LIBRARY, name); mkdirSync(dir, { recursive: true });
		run('INSERT INTO node (parent_id, owner_id, name, sort_key, is_folder, fskey, created_at) VALUES (1, ?, ?, ?, 1, ?, ?)', id, name, sortKey(name), statKey(dir).fskey, Date.now());
	});
	return password;
}
function resetTo(id: number, hash: string) {
	run('UPDATE user SET password_hash = ?, disabled_at = NULL WHERE id = ?', hash, id);
	run('DELETE FROM session WHERE user_id = ?', id);
}
export function setDisabled(id: number, disabled: boolean) {
	run('UPDATE user SET disabled_at = ? WHERE id = ?', disabled ? Date.now() : null, id);
	if (disabled) run('DELETE FROM session WHERE user_id = ?', id);
}
export const users = () => all<User & { disabled_at: number | null }>('SELECT id, name, is_admin, disabled_at FROM user ORDER BY name');
