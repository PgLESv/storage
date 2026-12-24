<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { call, watch } from '#lib/api.ts';
	import Edit from '#lib/Edit.svelte';
	import Langs from '#lib/Langs.svelte';
	import { prefs, setPref } from '#lib/prefs.svelte.ts';
	import { japanese } from '#lib/text.ts';
	import type { Block } from '#lib/types.ts';
	import { Zoom } from '#lib/zoom.svelte.ts';
	import ZoomBar from '#lib/ZoomBar.svelte';
	let { data } = $props();
	const pages = $derived(data.pages), total = $derived(data.pages.length), rtl = $derived(data.meta.rtl), single = $derived(prefs.mode === 'uma' || total === 1);
	let n = $state(untrack(() => data.start)), at = $state(untrack(() => data.start)), ratio = $state(untrack(() => data.pages[data.start - 1].ratio)), panel = $state(untrack(() => data.meta.language.startsWith('ja') || japanese(data.node.title))), editing = $state(false);
	let found = $state<Record<string, Block[]>>({}), wait = $state(''), error = $state(''), active = $state('0-0'), cutting = $state(false), hint = $state(''), box = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
	let sheet = $state<HTMLElement>(), list = $state<HTMLElement>(), strip = $state<HTMLElement>();
	const back = $derived(data.node.isFolder || data.node.media !== 'image' ? `/pasta/${data.node.id}` : data.node.href);
	const key = $derived(`${n}-${prefs.lang}`), blocks = $derived(found[key] ?? []), shown = $derived(prefs.mode === 'duas' ? pages.slice(n - 1, n + 1) : [pages[n - 1]]), jump = $derived(prefs.mode === 'duas' && !single ? 2 : 1);
	const target = (i: number) => ({ id: pages[i - 1].id, page: pages[i - 1].page, to: prefs.lang });

	const zoom = new Zoom(), sheets = $derived(single || prefs.mode === 'duas');
	$effect(() => { void prefs.mode; zoom.reset(); });
	$effect(() => { void n; untrack(() => zoom.start(rtl)); });

	let saving: ReturnType<typeof setTimeout>;
	function go(to: number, scroll = true) {
		to = Math.max(1, Math.min(total, to)); if (to === n) return;
		n = at = to; active = '0-0'; cutting = false; box = null; hint = ''; error = '';
		if (scroll && prefs.mode === 'rolagem') strip?.children[to - 1]?.scrollIntoView();
		void goto(`?p=${to}`, { replace: true, shallow: true, reset: false });
		if (to < total) new Image().src = pages[to].src;
		clearTimeout(saving); saving = setTimeout(save, 600);
	}
	const save = () => { if (total > 1) call(`/api/nodes/${data.node.id}/progress`, 'PUT', { locator: String(n), percent: Math.min(1, (n - 1 + shown.length) / total) }).catch(() => {}); };
	onMount(() => { save(); if (total > n) new Image().src = pages[n].src; return () => clearTimeout(saving); });
	$effect(() => {
		if (prefs.mode !== 'rolagem' || !strip) return;
		const el = strip, o = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) go([...el.children].indexOf(e.target) + 1, false); }, { root: el, rootMargin: '-50% 0px -50% 0px' });
		untrack(() => el.children[n - 1]?.scrollIntoView()); for (const c of el.children) o.observe(c);
		return () => o.disconnect();
	});

	async function translate() {
		const k = key, i = n; wait = k; error = '';
		try { const r = await call<{ blocks: Block[] }>('/api/translate/image', 'POST', target(i)); found[k] = r.blocks; } catch (e) { if (k === key) error = (e as Error).message; } finally { if (wait === k) wait = ''; }
	}
	const pick = (id: string) => { active = id; queueMicrotask(() => { const q = `[data-t="${id}"]`, area = sheet?.querySelector(q); list?.querySelector(q)?.scrollIntoView({ block: 'nearest' }); if (area) zoom.show(area); }); };
	const pos = (e: PointerEvent) => { const r = sheet!.getBoundingClientRect(), c = (v: number) => Math.min(1, Math.max(0, v)); return [c((e.clientX - r.left) / r.width), c((e.clientY - r.top) / r.height)]; };
	function down(e: PointerEvent) { if (!cutting) return; e.preventDefault(); const [x, y] = pos(e); box = { x0: x, y0: y, x1: x, y1: y }; sheet!.setPointerCapture(e.pointerId); }
	function drag(e: PointerEvent) { if (box && cutting) [box.x1, box.y1] = pos(e); }
	async function up() {
		if (!box || !cutting) return;
		const a = [Math.min(box.x0, box.x1), Math.min(box.y0, box.y1), Math.max(box.x0, box.x1), Math.max(box.y0, box.y1)], k = key, i = n;
		if (a[2] - a[0] < 0.01 || a[3] - a[1] < 0.01) { box = null; return; }
		cutting = false; hint = 'Lendo o trecho…';
		try {
			const r = await call<{ blocks: Block[] }>('/api/translate/image', 'POST', { ...target(i), area: a });
			if (r.blocks.length) { found[k] = [...(found[k] ?? []), ...r.blocks]; hint = ''; if (k === key) pick(`${found[k].length - r.blocks.length}-0`); } else hint = 'Não encontrei texto em japonês nessa área. Tente marcar um pouco mais em volta.';
		} catch (e) { hint = (e as Error).message; } finally { box = null; }
	}
	function keys(e: KeyboardEvent) {
		if (editing || (e.target as HTMLElement).matches('input, select') || e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === 'ArrowLeft') go(n + (rtl ? jump : -jump)); if (e.key === 'ArrowRight') go(n + (rtl ? -jump : jump));
		if (e.key === 'Escape') { if (cutting) { cutting = false; box = null; } else void goto(back); }
	}
</script>
<svelte:head><title>{data.meta.titleTr || data.node.title}, página {n}</title></svelte:head>
<svelte:window onkeydown={keys} />

{#snippet step(d: number)}<button class="simples" disabled={n + d < 1 || n + d > total} onclick={() => go(n + d)}>{d > 0 ? 'Próxima' : 'Anterior'}</button>{/snippet}

<section id="leitor" class={{ inteiro: !panel || !single }} aria-label="Leitor">
	<div class="barra">
		<a href={back}>Voltar</a>
		<p>{data.node.title}{data.meta.titleTr ? `, ${data.meta.titleTr}` : ''}</p>
		{#if total > 1}<select aria-label="Modo de leitura" value={prefs.mode} onchange={(e) => setPref('mode', e.currentTarget.value as typeof prefs.mode)}><option value="uma">Uma página</option><option value="duas">Duas páginas</option><option value="rolagem">Rolagem</option></select>{/if}
		{#if sheets}<ZoomBar {zoom} />{/if}
		{#if single}<button class="simples" aria-pressed={panel} onclick={() => (panel = !panel)}>{panel ? 'Fechar tradução' : 'Traduzir'}</button>{/if}
	</div>
	<div class={['palco', { zoomavel: sheets, perto: sheets && zoom.s > 1 }]} {@attach (single || prefs.mode === 'duas') && zoom.attach(() => cutting)}>
		{#if single}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class={['pagina', { recorte: cutting }]} style="--r:{ratio};{zoom.style}" bind:this={sheet} onpointerdown={down} onpointermove={drag} onpointerup={up} onpointercancel={() => (box = null)}>
				{#key n}<img src={(zoom.s > 1.2 && pages[n - 1].full) || pages[n - 1].src} alt="Página {n}" draggable="false" {@attach watch(() => (error = 'Não consegui abrir esta página.'), (i) => (ratio = i.naturalWidth / i.naturalHeight || 1))}>{/key}
				{#if panel}{#each blocks as b, i}
					{#each b.parts as p, j}{const id = $derived(`${i}-${j}`)}{#each p.areas as [x0, y0, x1, y1], k}<button class={['trecho', { ativo: id === active }]} data-t={id} tabindex={k ? -1 : 0} aria-hidden={k > 0} aria-pressed={id === active} aria-label="Bloco {i + 1}, frase {j + 1}" style="left:{x0 * 100}%;top:{y0 * 100}%;width:{(x1 - x0) * 100}%;height:{(y1 - y0) * 100}%" onclick={() => pick(id)}></button>{/each}{/each}
					{const [x0, y0, x1, y1] = $derived(b.parts[0].areas[0])}<span class="marca-n" aria-hidden="true" style="left:{(y1 - y0 > x1 - x0 ? (x0 + x1) / 2 : x0) * 100}%;top:{y0 * 100}%">{i + 1}</span>{/each}{/if}
				{#if box}<div class="moldura" style="left:{Math.min(box.x0, box.x1) * 100}%;top:{Math.min(box.y0, box.y1) * 100}%;width:{Math.abs(box.x1 - box.x0) * 100}%;height:{Math.abs(box.y1 - box.y0) * 100}%"></div>{/if}
			</div>
		{:else if prefs.mode === 'duas'}
			<div class="dupla" style="flex-direction:{rtl ? 'row-reverse' : 'row'};{zoom.style}">{#each shown as p, i (p.src)}<img src={(zoom.s > 1.2 && p.full) || p.src} alt="Página {n + i}" draggable="false">{/each}</div>
		{:else}
			<div class="corrida" bind:this={strip}>{#each pages as p, i (p.src)}<img src={p.src} alt="Página {i + 1}" loading="lazy" style="aspect-ratio:{p.ratio}">{/each}</div>
		{/if}
	</div>
	<div class="paginas">
		{#if total > 1}
			{@render step(rtl ? jump : -jump)}
			<input type="range" min="1" max={total} bind:value={at} onchange={() => go(at)} style="direction:{rtl ? 'rtl' : 'ltr'}" aria-label="Ir para a página">
			<output>Página {at} de {total}</output>
			{@render step(rtl ? -jump : jump)}
		{/if}
	</div>
	{#if panel && single}
		<aside class="painel" aria-label="Tradução da página">
			<header><h2>Tradução</h2><Langs /></header>
			{#if blocks.length}
				<ol class="trechos" bind:this={list}>{#each blocks as b, i}{#each b.parts as p, j}{const id = $derived(`${i}-${j}`)}
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
					<li class={{ ativo: id === active }} data-t={id} onclick={() => pick(id)}><strong>{j ? '' : i + 1}</strong><div>{#if p.ja}<p class="ja" lang="ja">{p.ja}</p>{/if}<p class="tr" lang={prefs.lang}>{p.tr}</p></div></li>{/each}{/each}</ol>
			{:else}<div class="aviso" style="flex:1" role="status">{#if error}<p class="falha">{error}</p>{:else if wait === key}<p>Lendo a página. A primeira vez demora mais.</p>{:else if found[key]}<p>Nenhum texto em japonês encontrado nesta página.</p>{:else}<p>O original fica intacto. O texto em japonês e a tradução aparecem aqui.</p>{/if}</div>{/if}
			<footer>
				{#if !found[key]}<button class="acao" disabled={wait === key} onclick={translate}>{wait === key ? 'Traduzindo…' : 'Traduzir página'}</button>{/if}
				<button class={found[key] ? 'acao' : 'simples'} aria-pressed={cutting} onclick={() => { cutting = !cutting; box = null; hint = ''; }}>{cutting ? 'Cancelar' : 'Traduzir um trecho'}</button>
				<p role="status">{cutting ? 'Arraste sobre o texto na página.' : hint || (found[key] ? 'Faltou algum texto? Marque a área dele na página.' : '')}</p>
				{#if data.node.mine && data.node.media !== 'image'}<button class="simples" onclick={() => (editing = true)}>Nomes desta obra</button>{/if}
			</footer>
		</aside>
	{/if}
</section>
{#if editing}<Edit id={data.node.id} toNames onclose={() => { editing = false; found = {}; }} />{/if}
