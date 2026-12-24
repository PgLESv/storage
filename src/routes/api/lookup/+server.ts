import { api } from '#lib/server/http.ts';
import { Fail } from '#lib/server/config.ts';
type Found = { title: string; author: string; publisher: string; published: string; description: string; language: string; source: string };
const read = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
/** Runs only when the user clicks: sends the search text, and nothing else, to Open Library and Google Books. */
export const GET = api(async (e) => {
	const q = (e.url.searchParams.get('q') ?? '').trim().slice(0, 200); if (!q) throw new Fail(422, 'Digite um título.');
	const all = await Promise.allSettled([
		read(`https://openlibrary.org/search.json?limit=5&fields=title,author_name,publisher,first_publish_year,language&q=${encodeURIComponent(q)}`).then((r) => (r.docs ?? []).map((d: Record<string, string[]>): Found => ({ title: String(d.title ?? ''), author: (d.author_name ?? []).join(', '), publisher: d.publisher?.[0] ?? '', published: String(d.first_publish_year ?? ''), description: '', language: '', source: 'Open Library' }))),
		read(`https://www.googleapis.com/books/v1/volumes?maxResults=5&q=${encodeURIComponent(q)}`).then((r) => (r.items ?? []).map(({ volumeInfo: v }: { volumeInfo: Record<string, string> & { authors?: string[] } }): Found => ({ title: v.title ?? '', author: (v.authors ?? []).join(', '), publisher: v.publisher ?? '', published: v.publishedDate ?? '', description: v.description ?? '', language: v.language ?? '', source: 'Google Books' })))
	]);
	if (all.every((r) => r.status === 'rejected')) throw new Fail(502, 'Os catálogos não responderam. Tente mais tarde.');
	return all.flatMap((r) => (r.status === 'fulfilled' ? (r.value as Found[]) : []));
});
