<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { call } from './api.ts';
	import { notice } from './notice.svelte.ts';
	type Item = { id: number; name: string; folder: number; date: number; thumb: string | null };
	let { id, pages, onclose }: { id: number; pages: boolean; onclose: () => void } = $props();
	let dialog: HTMLDialogElement, list = $state.raw<Item[]>([]), sel = $state.raw(new Set<number>()), byName = $state(false), changed = $state(false), over = $state(0), error = $state(''), busy = $state(true);
	const names = new Intl.Collator('pt-BR', { numeric: true });
	$effect(() => { dialog.showModal(); call<Item[]>(`/api/nodes/${id}/children?ordem`).then((l) => (list = l), (e) => (error = (e as Error).message)).finally(() => (busy = false)); });
	const set = (l: Item[], name = false) => { list = l; byName = name; changed = true; };
	/** Takes the items out and puts them back together at position to. */
	function place(ids: Set<number>, to: number) { const out = list.filter((i) => ids.has(i.id)), rest = list.filter((i) => !ids.has(i.id)); set([...rest.slice(0, to), ...out, ...rest.slice(to)]); }
	function drop(target: number) {
		over = 0; if (!sel.size || sel.has(target)) return;
		const at = list.findIndex((i) => i.id === target), first = list.findIndex((i) => sel.has(i.id)), before = list.slice(0, at).filter((i) => !sel.has(i.id)).length;
		place(sel, before + (first < at ? 1 : 0));
	}
	const toggle = (i: number) => { const s = new Set(sel); s.has(i) ? s.delete(i) : s.add(i); sel = s; };
	async function save(e: SubmitEvent) {
		e.preventDefault(); busy = true; error = '';
		try { await call(`/api/nodes/${id}`, 'PATCH', { order: byName ? [] : list.map((i) => i.id) }); notice.show('Ordem salva.'); await refreshAll(); dialog.close(); } catch (x) { error = (x as Error).message; } finally { busy = false; }
	}
</script>
<dialog bind:this={dialog} {onclose} class="ampla" aria-labelledby="t-ordem">
	<form onsubmit={save}>
		<div><h2 id="t-ordem">{pages ? 'Ordenar páginas' : 'Ordenar pasta'}</h2>
			<p>{pages ? 'A leitura começa na posição 1. ' : ''}Arraste, ou digite a nova posição. Para mover vários de uma vez, clique neles antes.</p></div>
		<div class="linha" style="margin:0;max-width:none;gap:4px 20px">
			{#if sel.size}<button type="button" class="simples" onclick={() => place(sel, 0)}>Pôr no começo</button><button type="button" class="simples" onclick={() => place(sel, list.length)}>Pôr no fim</button><button type="button" class="simples" onclick={() => (sel = new Set())}>Limpar seleção</button>
			{:else}<button type="button" class="simples" onclick={() => set([...list].sort((a, b) => (pages ? 0 : b.folder - a.folder) || names.compare(a.name, b.name)), true)}>Pelo nome</button><button type="button" class="simples" onclick={() => set([...list].sort((a, b) => a.date - b.date || names.compare(a.name, b.name)))}>Pela data</button><button type="button" class="simples" onclick={() => set([...list].reverse())}>Inverter</button>{/if}
		</div>
		<ol class="ordem">{#each list as i, k (i.id)}
			<li draggable="true" class={{ alvo: over === i.id }} ondragstart={(e) => { if (!sel.has(i.id)) sel = new Set([i.id]); e.dataTransfer?.setData('text/plain', i.name); }} ondragover={(e) => { e.preventDefault(); over = i.id; }} ondragend={() => (over = 0)} ondrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(i.id); }}>
				<label><input type="checkbox" class="oculto" checked={sel.has(i.id)} onchange={() => toggle(i.id)}><span class="miolinho">{#if i.thumb}<img src={i.thumb} alt="" loading="lazy" draggable="false">{:else}{i.folder ? 'Pasta' : 'Arquivo'}{/if}</span><small title={i.name}>{i.name}</small></label>
				<input type="number" min="1" max={list.length} value={k + 1} aria-label="Posição de {i.name}" onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} onchange={(e) => { const to = Math.round(Number(e.currentTarget.value)); if (to >= 1) place(new Set([i.id]), Math.min(to, list.length) - 1); e.currentTarget.value = String(list.findIndex((x) => x.id === i.id) + 1); }}>
			</li>{/each}</ol>
		<p role="alert">{error}</p>
		<div class="linha" style="margin:0"><button class="acao" disabled={busy || !changed}>Salvar ordem</button><button type="button" class="simples" onclick={() => dialog.close()}>Cancelar</button></div>
	</form>
</dialog>
