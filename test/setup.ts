import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export const root = mkdtempSync(join(tmpdir(), 'storage-'));
process.env.LIBRARY = join(root, 'library'); process.env.DATA = join(root, 'data'); process.env.MIN_FREE_GB = '0'; process.env.COMPACT_DAYS = '30'; process.env.OLLAMA_URL = '';
if (process.platform === 'win32') process.env.BSDTAR ??= 'C:/Windows/System32/tar.exe';
mkdirSync(process.env.LIBRARY); writeFileSync(join(process.env.LIBRARY, '.storage-root'), '');
