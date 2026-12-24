<script lang="ts">
	import type { Card } from './types.ts';
	let { c, sel, toggle }: { c: Card; sel?: Set<number> | null; toggle?: (id: number) => void } = $props();
	const cls = $derived(c.kind === 'obra' || c.kind === 'livro' || c.kind === 'serie' ? `obra${c.l < 150 ? ' pequena' : ''}` : c.kind === 'album' || c.kind === 'foto' ? `foto${c.media === 'video' ? ' video' : ''}` : c.kind === 'pasta' ? 'caixa' : 'arquivo');
	const style = $derived(cls.startsWith('obra') ? `--l:${c.l};--a:${c.a};--cor:${c.color};${c.light ? '--letra:#fff' : ''}` : undefined);
	const secret = $derived(!c.isPrivate ? '' : c.guests.length ? `, dividida com ${c.guests.join(', ')}` : ', privada');
</script>

{#snippet inside()}
	{#if sel}<input type="checkbox" checked={sel.has(c.id)} onchange={() => toggle?.(c.id)} aria-label="Selecionar {c.titleTr || c.title}">{/if}
	{#if cls.startsWith('obra')}
		{#if c.cover}<img src={c.cover} alt="" loading="lazy">{:else}<span class="sem-capa" aria-hidden="true">{c.title}</span>{/if}
		<span class="faixa"><b>{c.title}</b>{#if c.titleTr || c.author}<span>{c.titleTr || c.author}</span>{/if}<span>{c.info}</span></span>
	{:else if cls.startsWith('foto')}
		<img src={c.cover} alt="" loading="lazy"><div><b>{c.isFolder ? c.title : c.name}</b>{#if c.isFolder}<span>{c.info}{secret}</span>{:else}{#if c.author}<span>{c.author}</span>{/if}<span class="so-lista">{c.info}</span>{/if}</div>
	{:else if cls === 'caixa'}
		<div><b>{c.title}</b><span>{c.info}{secret}</span></div>
	{:else}
		<b>{c.name}</b><span>{c.info}</span>
	{/if}
{/snippet}

{#if sel}<label class={cls} {style}>{@render inside()}</label>{:else}<a class={cls} {style} href={c.href}>{@render inside()}</a>{/if}
