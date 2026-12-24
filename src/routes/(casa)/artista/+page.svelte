<script lang="ts">
	import Item from '#lib/Item.svelte';
	let { data } = $props();
</script>
<svelte:head><title>{data.name || 'Artista'}</title></svelte:head>
<div class="miolo">
	<div class="titulo"><h1>{data.name || 'Artista'}</h1>{#each data.handles as h (h)}<p><a href="/artista?nome={encodeURIComponent(h)}">{h}</a></p>{/each}<p>{data.total === 1 ? '1 obra' : `${data.total} obras`}{data.total > data.works.length ? `, mostrando ${data.works.length}` : ''}</p></div>
	{#if data.works.length}<ul class="estante">{#each data.works as c (c.id)}<li><Item {c} /></li>{/each}</ul>
	{:else}<div class="vazio"><p>Nenhuma obra que você pode ver tem este nome como artista ou autor.</p>{#if data.name}<a href="/busca?q={encodeURIComponent(data.name)}">Buscar “{data.name}” no acervo</a>{/if}</div>{/if}
</div>
