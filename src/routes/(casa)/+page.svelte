<script lang="ts">
	import Item from '#lib/Item.svelte';
	import NewFolder from '#lib/NewFolder.svelte';
	import Visibility from '#lib/Visibility.svelte';
	import { uploads } from '#lib/uploads.svelte.ts';
	let { data } = $props();
	let creating = $state(false);
</script>
<svelte:head><title>{data.mine ? 'Minhas pastas' : 'De outras pessoas'}</title></svelte:head>
<h1 class="oculto">{data.mine ? 'Minhas pastas' : 'De outras pessoas'}</h1>
{#if data.mine}<div class="miolo">{#if creating}<NewFolder ondone={() => (creating = false)} />{:else}<button class="simples" onclick={() => (creating = true)}>Nova pasta</button>{/if}</div>{/if}
{#each data.shelves as s (s.id)}
	<section class="pasta">
		<div class="rotulo"><h2><a href="/pasta/{s.id}">{s.title}</a></h2><span class="so-lista">{s.total === 1 ? '1 item' : `${s.total} itens`}</span><Visibility c={s} mine={data.mine} /></div>
		<ul class="fileira">
			{#each s.items as i (i.id)}<li><Item c={i} /></li>{:else}<li class="vermais"><p>Vazia</p></li>{/each}
			{#if s.total > s.items.length}<li class="vermais"><a href="/pasta/{s.id}">Ver os {s.total} itens</a></li>{/if}
		</ul>
	</section>
{:else}
	<div class="miolo"><div class="vazio">{#if data.mine}<p>Você ainda não tem pastas. Crie a primeira ou envie arquivos.</p><button class="acao" onclick={() => uploads.ask()}>Enviar arquivos</button>{:else}<p>Ninguém mais tem pastas visíveis para você.</p>{/if}</div></div>
{/each}
