<script lang="ts">
	import { untrack } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { call } from '#lib/api.ts';
	import Batch from '#lib/Batch.svelte';
	import Edit from '#lib/Edit.svelte';
	import Facts from '#lib/Facts.svelte';
	import Item from '#lib/Item.svelte';
	import NewFolder from '#lib/NewFolder.svelte';
	import { notice } from '#lib/notice.svelte.ts';
	import Order from '#lib/Order.svelte';
	import type { Card, Folder } from '#lib/types.ts';
	import { uploads } from '#lib/uploads.svelte.ts';
	import Visibility from '#lib/Visibility.svelte';
	let { data } = $props();
	const n = $derived(data.node), id = $derived(data.node.id), m = $derived(data.meta), obra = $derived(data.pages !== null), series = $derived(data.series), livro = $derived(data.node.media === 'book');
	let sel = $state<Set<number> | null>(null), creating = $state(false), allPages = $state(false), editing = $state(0), batch = $state(false), ordering = $state(false), folders = $state<Folder[]>([]);
	// resets together with data.items: leftovers would show an item twice and crash the page
	let more = $derived.by(() => { void data.items; return [] as Card[]; });
	const items = $derived([...data.items, ...more]), one = $derived(sel?.size === 1 ? items.find((i) => sel!.has(i.id)) : undefined);
	// the list changed: whatever is still on screen stays selected
	$effect(() => { const now = new Set(data.items.map((i) => i.id)); untrack(() => { if (sel) sel = new Set([...sel].filter((i) => now.has(i))); }); });
	// only when switching folders; n changes on every refresh, id does not
	$effect(() => { void id; sel = null; creating = false; allPages = false; editing = 0; batch = false; ordering = false; });
	const toggle = (id: number) => { const s = new Set(sel); s.has(id) ? s.delete(id) : s.add(id); sel = s; };
	$effect(() => { if (sel?.size && !folders.length) call<Folder[]>('/api/folders').then((f) => (folders = f)).catch(() => {}); });
	const act = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { notice.show((e as Error).message); } await refreshAll(); };
	const plural = (k: number, a: string, b: string) => (k === 1 ? a : b.replace('#', String(k)));
	const created = () => { creating = false; folders = []; };
	const inTree = (f: Folder) => { const here = data.trail.map((t) => t.name).join(' / '); return items.some((i) => sel?.has(i.id) && i.isFolder && (f.id === i.id || f.path.startsWith(`${here} / ${i.name} / `))); };
	const move = (to: number, path: string) => act(async () => {
		const ids = [...sel!], r = await call<{ from: unknown[]; opened: string[] }>('/api/nodes/move', 'POST', { ids, to }); sel = null; folders = [];
		notice.show(`${plural(ids.length, 'Movido', '# itens movidos')} para ${path}.${r.opened.length ? ` Agora ${r.opened.join(', ')} também ${r.opened.length > 1 || r.opened[0] === 'todas as contas' ? 'veem' : 'vê'}.` : ''}`, () => call('/api/nodes/move', 'POST', { back: r.from }));
	});
	const trash = (ids: number[], leave = '') => act(async () => {
		await call('/api/nodes/trash', 'POST', { ids }); sel = null; folders = [];
		notice.show(leave || plural(ids.length, '1 item foi para a lixeira.', '# itens foram para a lixeira.'), () => call('/api/nodes/restore', 'POST', { ids }));
		if (leave) await goto(data.trail.length > 1 ? `/pasta/${data.trail.at(-2)!.id}` : '/');
	});
	async function loadMore() {
		const from = id, at = items.length;
		try { const next = await call<Card[]>(`/api/nodes/${from}/children?offset=${at}`); if (id === from && items.length === at) more = [...more, ...next]; } catch (e) { notice.show((e as Error).message); }
	}
	const trashThis = () => trash([n.id], n.isFolder ? `A pasta ${n.title} foi para a lixeira com tudo o que tinha dentro.` : `${n.title} foi para a lixeira.`);
	let filling = $state(false);
	const all = $derived(!!sel && sel.size > 0 && sel.size >= items.length && items.length >= data.total);
	/** Includes items not loaded yet: otherwise "all" would mean only the first part of the folder. */
	async function selectAll() {
		const from = id; filling = true;
		while (id === from && items.length < data.total) { const k = items.length; await loadMore(); if (items.length <= k) break; }
		filling = false;
		if (id === from && sel && items.length >= data.total) sel = new Set(items.map((i) => i.id));
	}

	const at = $derived(Number(data.progress?.locator) || 0), shown = $derived(data.pages && !allPages ? data.pages.slice(0, 24) : (data.pages ?? []));
</script>
<svelte:head><title>{m.titleTr || n.title}</title></svelte:head>

{#snippet selecting()}<button class="simples" aria-pressed={!!sel} onclick={() => (sel = sel ? null : new Set())}>{sel ? 'Parar de selecionar' : 'Selecionar'}</button>{#if sel}<button class="simples" disabled={filling} onclick={() => (all ? (sel = new Set()) : selectAll())}>{filling ? 'Selecionando…' : all ? 'Limpar seleção' : 'Selecionar tudo'}</button>{/if}{/snippet}
<div class="miolo">
	<nav class="trilha" aria-label="Onde você está"><a href={n.mine ? '/' : '/?outros'}>{n.mine ? 'Minhas pastas' : 'De outras pessoas'}</a>{#each data.trail.slice(0, -1) as t (t.id)}{' / '}<a href="/pasta/{t.id}">{t.name}</a>{/each}</nav>
	{#if obra || series}
		<div class="ficha">
			<div class="obra" style="--l:{n.l};--a:{n.a};--cor:{n.color};{n.light ? '--letra:#fff' : ''}">{#if n.cover}<img src={n.cover} alt="Capa">{:else}<span class="sem-capa">{n.title}</span>{/if}<span class="faixa"><b>{n.title}</b>{#if n.titleTr || n.author}<span>{n.titleTr || n.author}</span>{/if}<span>{n.info}</span></span></div>
			<div>
				<h1 lang={m.language || undefined}>{n.title}</h1>{#if m.titleTr}<p class="traduzido">{m.titleTr}</p>{/if}
				<Facts {m} media={n.media} base={data.base}>
					{#if series}<dt>Volumes</dt><dd>{series.count}{m.volumes ? ` de ${m.volumes}` : ''}{series.read ? `, ${series.read} ${series.read === 1 ? 'lido' : 'lidos'}` : ''}</dd>{#if series.missing}<dt>Faltam</dt><dd>{series.missing}</dd>{/if}
					{:else if !livro}<dt>Páginas</dt><dd>{data.pages!.length}</dd>
						<dt>Leitura</dt><dd>{m.rtl ? 'Da direita para a esquerda' : 'Da esquerda para a direita'}{#if n.mine}{' '}<button class="simples" onclick={() => act(() => call(`/api/nodes/${n.id}`, 'PATCH', { meta: { rtl: !m.rtl } }))}>Inverter</button>{/if}</dd>{/if}
				</Facts>
				{#if m.description}<p style="max-width:65ch;margin-bottom:28px">{m.description}</p>{/if}
				<div class="linha" style="align-items:center;gap:10px 24px">
					{#if series}{#if series.next}<a class="acao" href={series.next.href}>{series.next.label}</a>{:else if series.count}<p>Você leu todos os volumes.</p>{/if}
					{:else if livro}<a class="acao" href="/livro/{n.id}">{n.percent ? 'Continuar a ler' : 'Começar a ler'}</a>
					{:else if data.pages!.length}<a class="acao" href="/ler/{n.id}?p={at || 1}">{at ? `Continuar na página ${at}` : 'Começar a ler'}</a>{/if}
					{#if !n.isFolder}<a href="/raw/{n.id}" target="_blank" rel="noreferrer">{n.media === 'pdf' ? 'Abrir o PDF original' : 'Baixar'}</a>{/if}
					{#if n.mine}<button class="simples" onclick={() => (editing = n.id)}>Editar dados</button>{#if n.isFolder}<button class="simples" onclick={() => uploads.ask()}>{series ? 'Adicionar volumes' : 'Adicionar páginas'}</button>{#if series}<button class="simples" onclick={() => (creating = !creating)}>Nova pasta</button>{:else if data.pages!.length > 1}<button class="simples" onclick={() => (ordering = true)}>Ordenar páginas</button>{/if}{/if}<button class="simples" onclick={trashThis}>{n.isFolder ? 'Apagar pasta' : 'Mover para a lixeira'}</button>{/if}
					{#if n.isFolder || !n.mine}<Visibility c={n} mine={n.mine} from={n.privateFrom} />{/if}
				</div>
			</div>
		</div>
		{#if series}
			{#if creating}<NewFolder parentId={n.id} ondone={created} />{/if}
			<div class="linha" style="align-items:baseline;max-width:none"><h2 class="sub">Volumes</h2>{#if n.mine && items.length}{@render selecting()}{/if}</div>
			{#if series.count}<ul class="estante">{#each items.slice(0, series.count) as i (i.id)}<li><Item c={i} {sel} {toggle} /></li>{/each}</ul>
			{:else}<div class="vazio"><p>Esta série ainda não tem volumes. Envie EPUB, PDF ou CBZ, ou uma pasta de imagens para cada volume.</p></div>{/if}
		{:else if data.pages!.length}
			<h2 class="sub">Páginas</h2>
			<ol class="folhas" style="direction:{m.rtl ? 'rtl' : 'ltr'}">
				{#each shown as p, i}<li><a href="/ler/{n.id}?p={i + 1}" aria-label="Página {i + 1}"><span style="aspect-ratio:{p.ratio}">{#if p.src}<img src={p.src} alt="" loading="lazy">{/if}</span><small class={{ aqui: i + 1 === at }} dir="ltr">{i + 1}{i + 1 === at ? ', parou aqui' : ''}</small></a></li>{/each}
			</ol>
			{#if shown.length < data.pages!.length}<button class="simples" onclick={() => (allPages = true)}>Mostrar as {data.pages!.length} páginas</button>{/if}
		{:else if !livro}<div class="vazio"><p>Este artbook ainda não tem páginas.</p></div>{/if}
		{#if items.length > (series?.count ?? 0)}<h2 class="sub">Outros arquivos</h2><ul class="estante">{#each items.slice(series?.count ?? 0) as i (i.id)}<li><Item c={i} {sel} {toggle} /></li>{/each}</ul>{/if}
	{:else}
		<div class="titulo"><h1>{n.title}</h1><p>{data.total === 1 ? '1 item' : `${data.total} itens`}</p><Visibility c={n} mine={n.mine} from={n.privateFrom} />
			<div class="acoes">
				{#if n.cover}<a class="simples" href="/ler/{n.id}">Ver em sequência</a>{/if}
				{#if n.mine}<button class="simples" onclick={() => (creating = !creating)}>Nova pasta</button><button class="simples" onclick={() => (editing = n.id)}>Editar pasta</button><button class="simples" onclick={trashThis}>Apagar pasta</button>{#if items.length > 1}<button class="simples" onclick={() => (ordering = true)}>Ordenar</button>{/if}{#if items.length}{@render selecting()}{/if}{/if}
			</div>
		</div>
		<Facts m={m} media={n.media} base={data.base} />
		{#if m.description}<p style="max-width:65ch">{m.description}</p>{/if}
		{#if creating}<NewFolder parentId={n.id} ondone={created} />{/if}
		{#if items.length}
			<ul class="estante">{#each items as i (i.id)}<li><Item c={i} {sel} {toggle} /></li>{/each}</ul>
			{#if items.length < data.total}<button class="simples" onclick={loadMore}>Mostrar mais {Math.min(200, data.total - items.length)}</button>{/if}
		{:else}<div class="vazio"><p>Esta pasta está vazia.</p>{#if n.mine}<button class="acao" onclick={() => uploads.ask()}>Enviar arquivos para cá</button>{/if}</div>{/if}
	{/if}
</div>

{#if sel?.size}<div class="aba" id="selecao" role="region" aria-label="Itens selecionados">
	<span role="status">{plural(sel.size, '1 selecionado', '# selecionados')}</span>
	<select aria-label="Mover para outra pasta" onchange={(e) => { const f = folders.find((x) => x.id === Number(e.currentTarget.value)); if (f) move(f.id, f.path); }}>
		<option value="">Mover para…</option>{#each folders.filter((f) => f.id !== n.id && !inTree(f)) as f (f.id)}<option value={f.id}>{f.path}</option>{/each}
	</select>
	{#if one}<button class="simples" onclick={() => (editing = one.id)}>Editar dados</button>
		{#if !one.isFolder}<a href="/raw/{one.id}?baixar" download>Baixar</a>{/if}
		{#if one.archive}<button class="simples" onclick={() => act(async () => { await call(`/api/nodes/${one.id}/extract`, 'POST'); sel = null; notice.show('Abrindo como artbook. A pasta aparece aqui em instantes.'); setTimeout(() => refreshAll(), 5000); })}>Abrir como artbook</button>{/if}
		{#if one.cover && !one.isFolder}<button class="simples" onclick={() => act(async () => { await call(`/api/nodes/${n.id}`, 'PATCH', { coverId: one.id }); sel = null; notice.show('Capa da pasta trocada.'); })}>Usar como capa</button>{/if}{/if}
	{#if sel.size > 1}<button class="simples" onclick={() => (batch = true)}>Editar dados dos {sel.size}</button>{/if}
	<button class="simples" onclick={() => trash([...sel!])}>Mover para a lixeira</button>
</div>{/if}
{#if ordering}<Order id={n.id} pages={obra} onclose={() => (ordering = false)} />{/if}
{#if batch && sel}<Batch ids={[...sel]} onclose={() => (batch = false)} />{/if}
{#if editing}{#key editing}<Edit id={editing} onclose={() => (editing = 0)} />{/key}{/if}
