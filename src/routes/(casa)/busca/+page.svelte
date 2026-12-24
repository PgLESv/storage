<script lang="ts">
	import { plain } from '#lib/text.ts';
	let { data } = $props();
	const names = { serie: 'Séries', obra: 'Artbooks', livro: 'Livros', album: 'Álbuns', foto: 'Fotos', pasta: 'Pastas', arquivo: 'Arquivos' };
	type Kind = keyof typeof names;
	let filter = $state<Kind | ''>('');
	const kinds = $derived((Object.keys(names) as Kind[]).filter((k) => data.found.some((f) => f.kind === k)));
	const list = $derived(filter && kinds.includes(filter) ? data.found.filter((f) => f.kind === filter) : data.found);
	/** Highlights the first match. Compares letter by letter, without accents, to land in the right place. */
	function parts(s: string) {
		const cs = Array.from(s), low = cs.map((c) => plain(c) || ' ');
		for (const t of plain(data.q).split(/\s+/).filter(Boolean)) for (let i = 0; i < cs.length; i++) { let j = i, acc = ''; while (acc.length < t.length && j < cs.length) acc += low[j++]; if (acc === t) return [cs.slice(0, i).join(''), cs.slice(i, j).join(''), cs.slice(j).join('')]; }
		return [s, '', ''];
	}
</script>
<svelte:head><title>Busca: {data.q}</title></svelte:head>
{#snippet hit(s: string)}{const [a, b, c] = $derived(parts(s))}{a}{#if b}<mark>{b}</mark>{/if}{c}{/snippet}
<div class="miolo">
	<h1 class="achou" aria-live="polite">{!data.q ? 'Busque por título, autor ou tag' : data.more ? `Mais de 200 resultados para “${data.q}”` : data.found.length ? `${data.found.length} ${data.found.length === 1 ? 'resultado' : 'resultados'} para “${data.q}”` : `Nada encontrado para “${data.q}”`}</h1>
	{#if !data.found.length && data.tags.length}<div class="vazio"><p>{data.q ? 'Confira a grafia, ou tente uma destas tags:' : 'Tags do acervo:'}</p><p>{#each data.tags as t, i}{i ? ', ' : ''}<a href="/busca?q={encodeURIComponent(t)}">{t}</a>{/each}</p></div>{/if}
	{#if kinds.length > 1}<div class="filtros" role="group" aria-label="Tipo"><button aria-pressed={!filter || !kinds.includes(filter)} onclick={() => (filter = '')}>Tudo</button>{#each kinds as k}<button aria-pressed={filter === k} onclick={() => (filter = k)}>{names[k]}</button>{/each}</div>{/if}
	<ul class="achados">{#each list as f (f.id)}<li><a href={f.href}>
		<span class="mini {f.kind}" style={f.kind === 'obra' || f.kind === 'livro' || f.kind === 'serie' ? `aspect-ratio:${f.l}/${f.a}` : undefined}>{#if f.cover && f.kind !== 'arquivo'}<img src={f.cover} alt="" loading="lazy">{/if}</span>
		<span><b>{@render hit(f.title)}</b>{#if f.titleTr}<span>{@render hit(f.titleTr)}</span>{/if}{#if f.author}<span>{@render hit(f.author)}</span>{/if}{#each f.tags as t}<span>Tag: {@render hit(t)}</span>{/each}</span>
		<span class="lugar">{f.ownerId !== data.user.id ? `de ${f.owner}, ` : ''}{f.place ? `em ${f.place}` : 'pasta principal'}{#if f.hidden}<br>{f.ownerId !== data.user.id ? 'Dividida com você' : f.guests.length ? `Você e ${f.guests.join(', ')} veem` : 'Só você vê'}{/if}</span></a></li>{/each}</ul>
</div>
