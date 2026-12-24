<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { call } from './api.ts';
	import type { Card } from './types.ts';
	let { c, mine, from = '' }: { c: Pick<Card, 'id' | 'title' | 'isPrivate' | 'hidden' | 'guests' | 'owner'>; mine: boolean; from?: string } = $props();
	const uid = $props.id(), who = $derived(c.guests.length ? `Você e ${c.guests.join(', ')} veem` : 'Só você vê');
	let dialog = $state<HTMLDialogElement>()!, others = $state<string[]>([]), mode = $state<'todos' | 'eu' | 'alguns'>('todos'), picked = $state<string[]>([]), error = $state(''), busy = $state(false);
	const missing = $derived(mode === 'alguns' && !picked.length);
	async function open() {
		mode = !c.isPrivate ? 'todos' : c.guests.length ? 'alguns' : 'eu'; picked = [...c.guests]; error = ''; dialog.showModal();
		try { others = await call<string[]>('/api/users'); picked = picked.filter((g) => others.includes(g)); } catch (e) { error = (e as Error).message; }
	}
	async function save(e: SubmitEvent) {
		e.preventDefault(); if (missing) return; busy = true; error = '';
		try { await call(`/api/nodes/${c.id}`, 'PATCH', { isPrivate: mode !== 'todos', guests: mode === 'alguns' ? picked : [] }); dialog.close(); await refreshAll(); } catch (x) { error = (x as Error).message; } finally { busy = false; }
	}
</script>

{#if !mine}<p>de {c.owner}</p>
{:else if from}<p>{who}, porque está em {from}</p>
{:else}<button class={['simples visib', { fechada: c.isPrivate }]} onclick={open}>{c.isPrivate ? who : 'Todas as contas veem'}</button>
	<dialog bind:this={dialog} aria-labelledby="{uid}-t">
		<form onsubmit={save}>
			<h2 id="{uid}-t">Quem vê “{c.title}”?</h2>
			<fieldset>
				<legend class="oculto">Quem vê</legend>
				<label class="opcao"><input type="radio" name="{uid}-q" value="todos" bind:group={mode}> Todas as contas</label>
				<label class="opcao"><input type="radio" name="{uid}-q" value="eu" bind:group={mode}> Só eu</label>
				<label class="opcao"><input type="radio" name="{uid}-q" value="alguns" bind:group={mode} disabled={!others.length}> <span>Eu e quem eu escolher{#if !others.length}<br><small>Ainda não há outras contas</small>{/if}</span></label>
				{#if mode === 'alguns'}<div class="nova">{#each others as o (o)}<label class="opcao"><input type="checkbox" value={o} bind:group={picked}> {o}</label>{/each}</div>{/if}
			</fieldset>
			<div class="pe">
				<p class={{ falha: error }} role={error ? 'alert' : undefined}>{error || (missing ? 'Escolha pelo menos uma conta.' : 'Vale para tudo dentro da pasta, menos para as pastas privadas que estiverem nela. Só você pode mudar ou apagar.')}</p>
				<button class="acao" disabled={busy || missing}>Salvar</button>
				<button type="button" class="simples" onclick={() => dialog.close()}>Cancelar</button>
			</div>
		</form>
	</dialog>{/if}
