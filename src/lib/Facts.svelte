<script lang="ts">
	import type { Snippet } from 'svelte';
	import { people } from './text.ts';
	import type { Base, Meta } from './types.ts';
	/* Details of the work. Whatever the item lacks comes from the artbook or series it belongs to */
	let { m, media, base = null, children }: { m: Meta; media: string | null; base?: Base | null; children?: Snippet } = $props();
	const status: Record<string, string> = { andamento: 'Em andamento', completa: 'Completa', pausada: 'Pausada', cancelada: 'Cancelada' };
	const inBook = $derived(base?.media === 'gallery' ? base.meta : null), b = $derived(base?.meta), novel = $derived(media === 'novel' || base?.media === 'novel');
	const art = $derived(['image', 'video', 'gallery'].includes(media ?? '') && (!base || !!inBook));
	const author = $derived(m.author || b?.author || ''), artist = $derived(m.artist || b?.artist || ''), handle = $derived(m.handle || b?.handle || ''), event = $derived(m.event || inBook?.event || ''), link = $derived(m.link || inBook?.link || '');
	const published = $derived([m.publisher || b?.publisher, m.published || inBook?.published].filter(Boolean).join(', ')), tags = $derived([...new Set([...m.tags, ...(b?.tags ?? [])])]);
	const host = (s: string) => (URL.canParse(s) ? new URL(s).hostname.replace(/^www\./, '') : s);
</script>
{#snippet who(names: string[])}<dd>{#each names as p, i}{i ? ', ' : ''}<a href="/artista?nome={encodeURIComponent(p)}">{p}</a>{/each}</dd>{/snippet}
<dl class="dados">
	{#if author}<dt>{art ? 'Artista' : 'Autor'}</dt>{@render who(people(author))}{/if}
	{#if artist}<dt>{novel ? 'Ilustrador' : 'Artista'}</dt>{@render who(people(artist))}{/if}
	{#if handle}<dt>Perfil</dt>{@render who([handle])}{/if}
	{#if base}<dt>{inBook ? 'Artbook' : 'Série'}</dt><dd><a href="/pasta/{base.id}">{base.title}</a></dd>{:else if m.series}<dt>Série</dt><dd>{m.series}{m.seriesIndex !== null ? `, nº ${m.seriesIndex}` : ''}</dd>{/if}
	{#if m.status}<dt>Situação</dt><dd>{status[m.status]}</dd>{/if}
	{@render children?.()}
	{#if published}<dt>{art ? 'Data' : 'Publicação'}</dt><dd>{published}</dd>{/if}
	{#if event}<dt>Evento</dt><dd>{event}</dd>{/if}
	{#if link}<dt>Original</dt><dd><a href={link} target="_blank" rel="noreferrer noopener">{host(link)}</a></dd>{/if}
	{#if tags.length}<dt>Tags</dt><dd>{#each tags as t, i}{i ? ', ' : ''}<a href="/busca?q={encodeURIComponent(t)}">{t}</a>{/each}</dd>{/if}
</dl>
