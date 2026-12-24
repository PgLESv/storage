import { admin, api, body } from '#lib/server/http.ts';
import { retry } from '#lib/server/jobs.ts';
import { scan } from '#lib/server/scan.ts';
export const POST = api(async (e) => { admin(e); const a = (await body(e)).action; if (a === 'scan') await scan(); if (a === 'retry') retry(); });
