import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Fail, FFMPEG, FFPROBE, GPU, TMP, VIDEOS } from './config.ts';
import { get } from './db.ts';
import { exec } from './exec.ts';
import { formats, needLibrary, pathOf, roomFor, type Node } from './nodes.ts';

/* Videos the browser cannot open get an MP4 copy. The original never changes, and it is the one you download */
type Stream = { codec_type: string; codec_name?: string; pix_fmt?: string; disposition?: { attached_pic?: number } };
export type Probe = { streams?: Stream[]; format?: { format_name?: string; bit_rate?: string } };
const safe = ['-protocol_whitelist', 'file,crypto,data', '-format_whitelist', formats];
export const videoFile = (n: Pick<Node, 'id' | 'mtime_ms'>) => join(VIDEOS, `${n.id}-${n.mtime_ms}.mp4`);

/** null = the browser can already open it. Otherwise, what must be re-encoded; the rest is just copied into the MP4. */
export function plan(p: Probe, name: string) {
	const v = p.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic), a = p.streams?.find((s) => s.codec_type === 'audio');
	if (!v) return null;
	const web = /\.webm$/i.test(name), eight = /^yuvj?420p$/.test(v.pix_fmt ?? '');
	const video = !((v.codec_name === 'h264' && eight) || v.codec_name === 'vp9' || v.codec_name === 'av1' || (v.codec_name === 'vp8' && web));
	const audio = !!a && !['aac', 'mp3', 'opus', ...(web ? ['vorbis'] : [])].includes(a.codec_name ?? '');
	const box = web || p.format?.format_name?.startsWith('mov');
	return video || audio || !box ? { video, audio } : null;
}
export const probe = async (path: string) => JSON.parse((await exec(FFPROBE, ['-v', 'error', ...safe, '-show_streams', '-show_format', '-of', 'json', path])).toString()) as Probe;

export async function convert(n: Node) {
	const path = pathOf(n.id), info = await probe(path), todo = plan(info, n.name), out = videoFile(n);
	if (!todo || existsSync(out)) return;
	needLibrary(); roomFor(n.size ?? 0);
	mkdirSync(TMP, { recursive: true }); mkdirSync(VIDEOS, { recursive: true });
	const tmp = join(TMP, `v-${n.id}.mp4`), rate = Math.min(8e6, Math.max(1e6, 1.5 * (Number(info.format?.bit_rate) || 8e6)));
	// at most 1920 on the longer side, never upscaled, with even dimensions
	const w = "'trunc(iw*min(1,1920/max(iw,ih))/2)*2'", h = "'trunc(ih*min(1,1920/max(iw,ih))/2)*2'";
	const make = (before: string[], video: string[]) => exec(FFMPEG, ['-v', 'error', '-y', ...before, ...safe, '-i', path, '-map', '0:V:0', '-map', '0:a:0?', ...video,
		...(todo.audio ? ['-c:a', 'aac', '-b:a', '160k', '-ac', '2'] : ['-c:a', 'copy']), '-movflags', '+faststart', '-f', 'mp4', tmp], { timeout: 6 * 3_600_000, calm: true });
	try {
		if (!todo.video) await make([], ['-c:v', 'copy']);
		else {
			// -noautorotate: rotating would mean moving frames off the GPU; the rotation flag travels in the MP4
			const card = existsSync(GPU) && await make(['-noautorotate', '-hwaccel', 'vaapi', '-hwaccel_device', GPU, '-hwaccel_output_format', 'vaapi'], ['-vf', `scale_vaapi=w=${w}:h=${h}:format=nv12`, '-c:v', 'h264_vaapi', '-b:v', String(Math.round(rate))]).then(() => true, (e) => { console.error('vídeo na placa:', (e as Error).message); return false; });
			if (!card) await make([], ['-vf', `scale=w=${w}:h=${h},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21']);
		}
		if (plan(await probe(tmp), 'a.mp4')) throw new Fail(422, 'A cópia convertida não ficou como esperado.');
		renameSync(tmp, out);
	} finally { rmSync(tmp, { force: true }); }
}
/** pronto = copy ready; fila = in progress; falhou = failed; null = the original is fine. */
export function videoState(n: Node): 'pronto' | 'fila' | 'falhou' | null {
	if (n.media !== 'video') return null;
	if (existsSync(videoFile(n))) return 'pronto';
	const j = get<{ status: string }>("SELECT status FROM job WHERE node_id = ? AND kind = 'convert'", n.id);
	return j ? (j.status === 'failed' ? 'falhou' : 'fila') : null;
}
