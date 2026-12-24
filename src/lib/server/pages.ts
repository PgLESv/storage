import { original } from './compact.ts';
import { Fail } from './config.ts';
import { pageFile } from './media.ts';
import { pathOf, seen } from './nodes.ts';
import type { User } from './auth.ts';
/** A page to view or translate: an image, or page n of a CBZ or PDF. */
export async function pageSource(id: number, n: number | undefined, u: User) {
	const node = seen(id, u);
	if (node.media === 'image') return { path: await original(id), key: `${id}-${node.mtime_ms}`, pdf: undefined };
	if (node.media !== 'comic' && node.media !== 'pdf') throw new Fail(404, 'Página não encontrada.');
	const path = await pageFile(node, n ?? 1);
	return { path, key: `${id}-${node.mtime_ms}-${n ?? 1}`, pdf: node.media === 'pdf' ? { file: pathOf(id), n: n ?? 1 } : undefined };
}
