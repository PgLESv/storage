import { api } from '#lib/server/http.ts';
import { Fail } from '#lib/server/config.ts';
import { enqueue, owned } from '#lib/server/nodes.ts';
import { isArchive } from '#lib/text.ts';
export const POST = api((e) => { const n = owned(Number(e.params.id), e.locals.user); if (n.is_folder || !isArchive(n.name)) throw new Fail(422, 'Só ZIP, CBZ, RAR e 7z podem virar artbook.'); enqueue('extract', n.id, true); });
