<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { call } from './api.ts';
	import { notice } from './notice.svelte.ts';
	/** Without parentId, creates a top-level folder. */
	let { parentId, ondone }: { parentId?: number; ondone: () => void } = $props();
	let name = $state(''), secret = $state(false), error = $state(''), busy = $state(false);
	async function create(e: SubmitEvent) {
		e.preventDefault(); if (busy) return; busy = true; error = '';
		try { await call('/api/nodes', 'POST', { parentId, name, isPrivate: secret }); notice.show(`Pasta ${name.trim()} criada.`); await refreshAll(); ondone(); } catch (x) { error = (x as Error).message; } finally { busy = false; }
	}
</script>
<form id="criar" onsubmit={create}>
	<!-- svelte-ignore a11y_autofocus -->
	<input type="text" bind:value={name} aria-label="Nome da nova pasta" placeholder="Nome da nova pasta" maxlength="80" autocomplete="off" required autofocus>
	{#if !parentId}<label class="opcao"><input type="checkbox" bind:checked={secret}> Só eu posso ver</label>{/if}
	<button class="acao" disabled={busy}>Criar</button><button type="button" class="simples" onclick={ondone}>Cancelar</button><p role="alert">{error}</p>
</form>
