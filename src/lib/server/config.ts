import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Modules in this folder also run outside Vite (tests and src/cli.ts): use process.env and relative .ts imports
const env = process.env;
export const LIBRARY = resolve(env.LIBRARY ?? 'dev/library');
export const DATA = resolve(env.DATA ?? 'dev/data');
export const BSDTAR = env.BSDTAR ?? 'bsdtar';
export const FFMPEG = env.FFMPEG ?? 'ffmpeg';
export const FFPROBE = env.FFPROBE ?? 'ffprobe';
/** Intel or AMD GPU for video conversion. Without it, the CPU does the work. */
export const GPU = env.GPU ?? '/dev/dri/renderD128';
export const CJXL = env.CJXL ?? 'cjxl';
export const DJXL = env.DJXL ?? 'djxl';
/** Days without being opened before a JPEG is compacted. 0 = never. */
export const COMPACT_DAYS = Number(env.COMPACT_DAYS ?? 0) || 0;
export const PYTHON = env.PYTHON ?? 'python3';
export const NDLOCR = env.NDLOCR ?? '';
export const OLLAMA_URL = env.OLLAMA_URL ?? '';
export const TRANSLATE_MODEL = env.TRANSLATE_MODEL ?? 'translategemma:4b';
export const MIN_FREE = Number(env.MIN_FREE_GB ?? 5) * 1e9;
export const CHUNK = 32 * 1024 * 1024;
export const TMP = resolve(LIBRARY, '.tmp');
export const TRASH = resolve(LIBRARY, '.trash');
/** Browser-friendly copies of videos. Kept on the large disk, next to the originals. */
export const VIDEOS = resolve(LIBRARY, '.videos');
export const THUMBS = resolve(DATA, 'thumbs');
export const PAGES = resolve(DATA, 'pages');

for (const d of [DATA, THUMBS, PAGES]) mkdirSync(d, { recursive: true });

/** Error with a message for the user and an HTTP status. */
export class Fail extends Error {
	status: number;
	constructor(status: number, message: string) { super(message); this.status = status; }
}
export const DAY = 86_400_000;
