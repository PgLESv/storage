<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { call } from './api.ts';
	import { notice } from './notice.svelte.ts';
	let { ids, onclose }: { ids: number[]; onclose: () => void } = $props();
	let dialog: HTMLDialogElement, m = $state({ author: '', handle: '', published: '', event: '', link: '' }), tags = $state(''), error = $state(''), busy = $state(false);
	$effect(() => dialog.showModal());
	const meta = $derived({ ...Object.fromEntries(Object.entries(m).filter(([, v]) => v.trim())), ...(tags.trim() && { tags: tags.split(',') }) }), empty = $derived(!Object.keys(meta).length);
	async function save(e: SubmitEvent) {
		e.preventDefault(); if (empty) return; busy = true; error = '';
		try { await call('/api/nodes/meta', 'POST', { ids, meta }); notice.show(`Dados salvos em ${ids.length} itens.`); await refreshAll(); dialog.close(); } catch (x) { error = (x as Error).message; } finally { busy = false; }
	}
</script>
<dialog bind:this={dialog} {onclose} aria-labelledby="t-lote">
	<form onsubmit={save}>
		<h2 id="t-lote">Editar {ids.length} itens</h2>
		<div class="campos">
			<label>Artista ou autor <input bind:value={m.author} maxlength="500"></label>
			<label>Perfil <input bind:value={m.handle} placeholder="@nome" maxlength="100"></label>
			<label>Data <input bind:value={m.published} placeholder="2024-05-31" maxlength="40"></label>
			<label>Evento <input bind:value={m.event} maxlength="500"></label>
			<label class="larga">Link original <input inputmode="url" bind:value={m.link} placeholder="https://" maxlength="2000"></label>
			<label class="larga">Adicionar tags, separadas por vírgula <input bind:value={tags}></label>
		</div>
		<div class="pe">
			<p class={{ falha: error }} role={error ? 'alert' : undefined}>{error || 'O campo vazio não muda nada. As tags se somam às que já existem.'}</p>
			<button class="acao" disabled={busy || empty}>Salvar</button>
			<button type="button" class="simples" onclick={() => dialog.close()}>Cancelar</button>
		</div>
	</form>
</dialog>
