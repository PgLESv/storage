<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { call } from '#lib/api.ts';
	import { notice } from '#lib/notice.svelte.ts';
	let { data } = $props();
	let asking = $state(0);
	const left = (t: number) => { const d = Math.max(0, 30 - Math.floor((data.now - t) / 86_400_000)); return d <= 1 ? 'some amanhã' : `some em ${d} dias`; };
	const act = async (fn: () => Promise<unknown>, done: string) => { try { await fn(); notice.show(done); await refreshAll(); } catch (e) { notice.show((e as Error).message); } };
	const restore = (id: number, to?: number) => act(() => call('/api/nodes/restore', 'POST', { ids: [id], to }), 'Restaurado.');
	const purge = (ids: number[]) => act(() => call('/api/nodes/purge', 'POST', { ids }), ids.length === 1 ? 'Apagado de vez.' : `${ids.length} itens apagados de vez.`);
</script>
<svelte:head><title>Lixeira</title></svelte:head>
<div class="miolo">
	<div class="titulo"><h1>Lixeira</h1><p>Só você vê. Cada item some 30 dias depois de apagado.</p>
		{#if data.items.length > 1}<div class="acoes"><button class={['simples', { falha: asking === -1 }]} onclick={() => { if (asking !== -1) asking = -1; else { asking = 0; purge(data.items.map((i) => i.id)); } }}>{asking === -1 ? `Apagar ${data.items.length} itens? Não dá para desfazer` : 'Esvaziar'}</button></div>{/if}</div>
	{#if !data.items.length}<div class="vazio"><p>A lixeira está vazia.</p></div>{/if}
	<ul class="lista">{#each data.items as i (i.id)}<li>
		<span>{i.name}<small>{i.is_folder ? 'Pasta' : 'Arquivo'}{i.origin ? `, estava em ${i.origin}` : ''}, {left(i.trashed_at)}</small></span>
		{#if i.alive}<button class="simples" onclick={() => restore(i.id)}>Restaurar</button>
		{:else}<select class="solto" aria-label="Restaurar {i.name} em qual pasta" onchange={(e) => { if (e.currentTarget.value) restore(i.id, Number(e.currentTarget.value)); }}><option value="">Restaurar em…</option>{#each data.folders as f}<option value={f.id}>{f.path}</option>{/each}</select>{/if}
		<button class={['simples', { falha: asking === i.id }]} onclick={() => { if (asking !== i.id) asking = i.id; else { asking = 0; purge([i.id]); } }}>{asking === i.id ? 'Apagar? Não dá para desfazer' : 'Apagar de vez'}</button>
	</li>{/each}</ul>
</div>
