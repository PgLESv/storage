<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { call } from './api.ts';
	import type { Base, Card, FolderType, Meta } from './types.ts';
	let { id, onclose, toNames = false }: { id: number; onclose: () => void; toNames?: boolean } = $props();
	type Found = { title: string; author: string; publisher: string; published: string; description: string; language: string; source: string };
	let dialog: HTMLDialogElement, node = $state<Card>(), m = $state<Meta>(), name = $state(''), tags = $state(''), type = $state<FolderType>(''), base = $state<Base | null>(null), error = $state(''), busy = $state(false), found = $state<Found[] | null>(null), looking = $state(false);
	$effect(() => {
		dialog.showModal();
		call<{ node: Card; meta: Meta; base: Base | null }>(`/api/nodes/${id}`).then((d) => { node = d.node; m = d.meta; name = d.node.name; tags = d.meta.tags.join(', '); type = d.node.isFolder ? ((d.node.media ?? '') as FolderType) : ''; base = d.base; }).catch((e) => (error = e.message));
	});
	const series = $derived(type === 'manga' || type === 'novel'), volume = $derived(!!base && base.media !== 'gallery'), novel = $derived(type === 'novel' || base?.media === 'novel');
	const art = $derived(!volume && (type === 'gallery' || node?.media === 'image' || node?.media === 'video')), paged = $derived(!!node && (node.isFolder || ['book', 'comic', 'pdf'].includes(node.media ?? '')));
	async function save(e: SubmitEvent) {
		e.preventDefault(); if (!node || !m) return; busy = true; error = '';
		try {
			await call(`/api/nodes/${id}`, 'PATCH', { meta: { ...m, tags: tags.split(',') }, ...(name.trim() !== node.name && { name }), ...(node.isFolder && type !== (node.media ?? '') && { type }) });
			await refreshAll(); dialog.close();
		} catch (x) { error = (x as Error).message; } finally { busy = false; }
	}
	async function lookup() { looking = true; error = ''; try { found = await call<Found[]>(`/api/lookup?q=${encodeURIComponent(`${m!.title || node!.title} ${m!.author}`.trim())}`); } catch (x) { error = (x as Error).message; } finally { looking = false; } }
	function use(f: Found) { for (const k of ['title', 'author', 'publisher', 'published', 'description', 'language'] as const) if (f[k]) m![k] = f[k]; found = null; }
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby="t-editar">
	<form onsubmit={save}>
		<h2 id="t-editar">Editar dados</h2>
		{#if m && node}
			<div class="campos">
				<label class="larga">{node.isFolder ? 'Nome da pasta' : 'Nome do arquivo'} <input bind:value={name} required maxlength="200"></label>
				{#if node.isFolder}<label class="larga">Tipo <select bind:value={type}><option value="">Pasta comum</option><option value="gallery">Artbook ou guidebook</option><option value="manga">Mangá, em volumes</option><option value="novel">Light novel, em volumes</option></select>
					{#if series && node.media !== type}<small>Cada livro, CBZ, PDF ou subpasta de imagens daqui vira um volume.</small>{/if}</label>{/if}
				<label class="larga">Título <input bind:value={m.title} placeholder={node.title}></label>
				<label class="larga">Título traduzido <input bind:value={m.titleTr}></label>
				<label>{art ? 'Artista' : 'Autor'} <input bind:value={m.author} placeholder={base?.meta.author}></label>
				{#if !art}<label>{novel ? 'Ilustrador' : 'Artista'} <input bind:value={m.artist} placeholder={base?.meta.artist}></label>{/if}
				<label>Perfil do artista <input bind:value={m.handle} placeholder={base?.meta.handle || '@nome'} maxlength="100"></label>
				<label>Data <input bind:value={m.published} placeholder="2024-05-31" maxlength="40"></label>
				<label class="larga">Link original <input inputmode="url" bind:value={m.link} placeholder="https://" maxlength="2000"></label>
				<label class={{ larga: !art && type !== 'gallery' }}>Tags, separadas por vírgula <input bind:value={tags} placeholder={base?.meta.tags.join(', ')}></label>
				{#if art || node.media === 'comic' || node.media === 'pdf'}<label>Evento <input bind:value={m.event} placeholder="Comiket 104"></label>{/if}
				{#if series}<label>Situação <select bind:value={m.status}><option value="">Não informada</option><option value="andamento">Em andamento</option><option value="completa">Completa</option><option value="pausada">Pausada</option><option value="cancelada">Cancelada</option></select></label>
					<label>Total de volumes <input type="number" min="1" max="5000" bind:value={m.volumes}></label>
				{:else if volume}<label>Número do volume <input type="number" step="any" bind:value={m.seriesIndex} placeholder={node.num === null ? '' : String(node.num)}></label>
				{:else if paged}<label>Série <input bind:value={m.series}></label><label>Número na série <input type="number" step="any" bind:value={m.seriesIndex}></label>{/if}
				{#if paged}<label>Editora <input bind:value={m.publisher} placeholder={base?.meta.publisher}></label>{/if}
				<label>Idioma, como ja ou pt <input bind:value={m.language} maxlength="20"></label>
				<label class="larga">Descrição <textarea bind:value={m.description}></textarea></label>
				{#if node.isFolder || ['book', 'comic', 'pdf'].includes(node.media ?? '')}<label class="larga">Nomes na tradução, um por linha <textarea bind:value={m.names} {@attach (el) => { if (toNames) el.focus(); }} placeholder={'霧島結衣 = Yui Kirishima\n結衣 = Yui'} maxlength="8000"></textarea></label>{/if}
				{#if node.isFolder || node.media === 'comic' || node.media === 'pdf'}<label class="opcao larga"><input type="checkbox" bind:checked={m.rtl}> Ler da direita para a esquerda</label>{/if}
			</div>
			{#if node.kind === 'livro' || node.kind === 'obra' || node.media === 'pdf'}
				<button type="button" class="simples" onclick={lookup} disabled={looking}>{looking ? 'Buscando…' : 'Buscar dados na internet'}</button>
				{#if found}{#if found.length}<ul class="catalogo">{#each found as f}<li><button type="button" onclick={() => use(f)}><b>{f.title}</b><small>{[f.author, f.publisher, f.published, f.source].filter(Boolean).join(', ')}</small></button></li>{/each}</ul>{:else}<p>Nada encontrado com esse título e autor.</p>{/if}{/if}
			{/if}
		{:else if !error}<p>Carregando…</p>{/if}
		<div class="pe">
			{#if error}<p class="falha" role="alert">{error}</p>{/if}
			<button class="acao" disabled={busy || !m}>Salvar</button>
			<button type="button" class="simples" onclick={() => dialog.close()}>Cancelar</button>
		</div>
	</form>
</dialog>
