import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { DATA } from './config.ts';

export const db = new DatabaseSync(join(DATA, 'storage.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON');

const migrations = [`
CREATE TABLE user (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  disabled_at   INTEGER
);
-- AUTOINCREMENT: ids are never reused, or the thumbnail of a deleted item would show up on another
CREATE TABLE node (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,        -- 1 = root; children of the root = one folder per account
  parent_id     INTEGER REFERENCES node(id) ON DELETE CASCADE,
  owner_id      INTEGER REFERENCES user(id),
  name          TEXT NOT NULL,
  sort_key      TEXT NOT NULL,                            -- natural order: 2 before 10
  search_text   TEXT NOT NULL DEFAULT '',                 -- lowercase, without accents
  is_folder     INTEGER NOT NULL,
  is_private    INTEGER NOT NULL DEFAULT 0,               -- what the owner set on this folder
  private_to    INTEGER REFERENCES user(id),              -- computed: the only one who can see it; NULL = everyone
  media         TEXT,                                     -- image video audio book pdf comic other; folders: gallery (artbook) manga novel
  size          INTEGER,
  mtime_ms      INTEGER,
  fskey         TEXT,                                     -- inode + creation time: recognizes items moved outside the app
  width         INTEGER,                                  -- of the cover or thumbnail; NULL = none
  height        INTEGER,
  color         TEXT,                                     -- dominant color of the cover
  cover_node_id INTEGER REFERENCES node(id) ON DELETE SET NULL,
  missing_at    INTEGER,                                  -- gone from disk
  trashed_at    INTEGER,
  trashed_from  INTEGER REFERENCES node(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,
  UNIQUE (parent_id, name)
);
CREATE INDEX node_list ON node(parent_id, media, sort_key);
CREATE INDEX node_fskey ON node(fskey);
CREATE INDEX node_cover ON node(cover_node_id) WHERE cover_node_id IS NOT NULL;
CREATE INDEX node_from ON node(trashed_from) WHERE trashed_from IS NOT NULL;
CREATE INDEX node_missing ON node(missing_at) WHERE missing_at IS NOT NULL;
CREATE INDEX node_trashed ON node(trashed_at) WHERE trashed_at IS NOT NULL;
CREATE TABLE metadata (
  node_id      INTEGER PRIMARY KEY REFERENCES node(id) ON DELETE CASCADE,
  title        TEXT,
  title_tr     TEXT,
  creators     TEXT,
  series       TEXT,
  series_index REAL,
  language     TEXT,
  publisher    TEXT,
  published    TEXT,
  description  TEXT,
  rtl          INTEGER NOT NULL DEFAULT 0,
  pages        INTEGER,
  edited       TEXT NOT NULL DEFAULT '[]'                 -- fields edited by hand: automatic reading leaves them alone
);
CREATE TABLE node_tag (
  node_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  tag     TEXT NOT NULL,
  PRIMARY KEY (node_id, tag)
) WITHOUT ROWID;
CREATE TABLE progress (
  user_id    INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  node_id    INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  locator    TEXT NOT NULL,
  percent    REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, node_id)
) WITHOUT ROWID;
CREATE INDEX progress_node ON progress(node_id);
CREATE TABLE session (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE upload (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  parent_id  INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  mtime_ms   INTEGER NOT NULL,
  extract    INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX upload_parent ON upload(parent_id);
CREATE TABLE job (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  kind      TEXT NOT NULL,                                -- process | extract
  node_id   INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  user_id   INTEGER REFERENCES user(id),
  keep      INTEGER NOT NULL DEFAULT 0,                   -- extract: keep the original file
  status    TEXT NOT NULL DEFAULT 'pending',              -- pending | running | failed
  attempts  INTEGER NOT NULL DEFAULT 0,
  run_after INTEGER NOT NULL DEFAULT 0,
  error     TEXT,
  UNIQUE (kind, node_id)
);
CREATE INDEX job_node ON job(node_id);
CREATE TABLE translation (
  key        TEXT PRIMARY KEY,
  result     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
INSERT INTO node (id, name, sort_key, is_folder, created_at) VALUES (1, '', '', 1, 0);
`, 'ALTER TABLE job DROP COLUMN user_id', `
ALTER TABLE metadata ADD COLUMN names TEXT;               -- proper names for the translation, one per line: 結衣 = Yui
ALTER TABLE node ADD COLUMN private_by INTEGER;           -- computed: the nearest private folder, which decides who can see it
CREATE TABLE share (                                      -- accounts invited to see a private folder
  folder_id INTEGER NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  PRIMARY KEY (folder_id, user_id)
) WITHOUT ROWID;
WITH RECURSIVE t(id, p) AS (
  SELECT id, CASE WHEN is_private THEN id END FROM node WHERE parent_id IS NULL AND trashed_at IS NULL
  UNION ALL SELECT c.id, CASE WHEN c.is_private THEN c.id ELSE t.p END FROM node c JOIN t ON c.parent_id = t.id)
UPDATE node SET private_by = t.p FROM t WHERE node.id = t.id;
INSERT OR IGNORE INTO job (kind, node_id) SELECT 'process', id FROM node WHERE media = 'video' AND trashed_at IS NULL AND missing_at IS NULL;
`, `
ALTER TABLE metadata ADD COLUMN artist TEXT;              -- illustrator or artist, when different from the author
ALTER TABLE metadata ADD COLUMN handle TEXT;              -- the artist's handle
ALTER TABLE metadata ADD COLUMN link TEXT;                -- original address
ALTER TABLE metadata ADD COLUMN event TEXT;
ALTER TABLE metadata ADD COLUMN status TEXT;              -- series status: andamento (ongoing) completa pausada cancelada
ALTER TABLE metadata ADD COLUMN volumes INTEGER;          -- total number of volumes in the series
`, `
ALTER TABLE node ADD COLUMN packed INTEGER;               -- bytes on disk of a compacted photo; 0 = tried, not worth it; NULL = as it was sent
ALTER TABLE node ADD COLUMN seen_at INTEGER;              -- last time someone opened the photo; NULL = created_at
UPDATE node SET seen_at = unixepoch() * 1000 WHERE media = 'image';
`];

const statements = new Map<string, StatementSync>();
function stmt(sql: string) {
	let s = statements.get(sql);
	if (!s) statements.set(sql, (s = db.prepare(sql)));
	return s;
}
type Params = (SQLInputValue | Record<string, SQLInputValue>)[];
export const get = <T>(sql: string, ...p: Params) => stmt(sql).get(...(p as SQLInputValue[])) as T | undefined;
export const all = <T>(sql: string, ...p: Params) => stmt(sql).all(...(p as SQLInputValue[])) as T[];
export const run = (sql: string, ...p: Params) => stmt(sql).run(...(p as SQLInputValue[]));

/** Synchronous transaction. Inside another one, it joins the outer one. */
export function tx<T>(fn: () => T): T {
	if (db.isTransaction) return fn();
	db.exec('BEGIN IMMEDIATE');
	try { const r = fn(); db.exec('COMMIT'); return r; }
	catch (e) { db.exec('ROLLBACK'); throw e; }
}

const version = get<{ user_version: number }>('PRAGMA user_version')!.user_version;
for (let v = version; v < migrations.length; v++) tx(() => { db.exec(migrations[v]); db.exec(`PRAGMA user_version = ${v + 1}`); });
