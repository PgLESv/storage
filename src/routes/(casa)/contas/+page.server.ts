import { error } from '@sveltejs/kit';
import { users } from '#lib/server/auth.ts';
import { failures } from '#lib/server/jobs.ts';
import { freeBytes, libraryReady } from '#lib/server/nodes.ts';
import { get } from '#lib/server/db.ts';
import { report } from '#lib/server/scan.ts';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = ({ locals }) => {
	if (!locals.user.is_admin) error(404, 'Não encontrado.');
	return { users: users(), failures: failures(), queue: get<{ n: number }>("SELECT count(*) AS n FROM job WHERE status <> 'failed'")!.n, ready: libraryReady(), free: libraryReady() ? freeBytes() : 0, scan: { ...report, notes: report.notes.slice(0, 200) } };
};
