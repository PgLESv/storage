<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { call, watch } from '#lib/api.ts';
	import Edit from '#lib/Edit.svelte';
	import Facts from '#lib/Facts.svelte';
	import { notice } from '#lib/notice.svelte.ts';
	import { Zoom } from '#lib/zoom.svelte.ts';
	import ZoomBar from '#lib/ZoomBar.svelte';
	let { data } = $props();
	const n = $derived(data.node), parent = $derived(data.trail.at(-2)), back = $derived(parent ? `/pasta/${parent.id}` : '/'), src = $derived(`/raw/${n.id}?${data.video === 'pronto' ? 'tela&' : ''}v=${n.mtime}`);
	const zoom = new Zoom();
	let editing = $state(false), broken = $state(0);
	$effect(() => { void n.id; zoom.reset(); });
	$effect(() => { if (data.video !== 'fila') return; const t = setInterval(() => void refreshAll(), 5000); return () => clearInterval(t); });
	const go = (id: number | null) => { if (id) void goto(`/ver/${id}`, { replace: true }); };
	async function trash() { try { await call('/api/nodes/trash', 'POST', { ids: [n.id] }); notice.show('1 item foi para a lixeira.', () => call('/api/nodes/restore', 'POST', { ids: [n.id] })); await goto(data.next ? `/ver/${data.next}` : back, { replace: true }); } catch (e) { notice.show((e as Error).message); } }
	function keys(e: KeyboardEvent) { if (editing || (e.target as HTMLElement).matches('video, audio, input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === 'ArrowLeft') go(data.prev); if (e.key === 'ArrowRight') go(data.next); if (e.key === 'Escape') void goto(back); }
</script>
<svelte:head><title>{n.name}</title></svelte:head>
<svelte:window onkeydown={keys} />
<section id="ver" aria-label="Visualizador">
	<div class="barra" style="flex-wrap:wrap;row-gap:0">
		<a href={back}>Voltar</a><p>{data.meta.title || n.name}</p>
		{#if data.prev || data.next}<button class="simples" disabled={!data.prev} onclick={() => go(data.prev)}>Anterior</button><button class="simples" disabled={!data.next} onclick={() => go(data.next)}>Próximo</button>{/if}
		{#if n.media === 'image' && broken !== n.id}<ZoomBar {zoom} />{/if}
		{#if n.media === 'image'}<a href="/ler/{n.id}">Ler e traduzir</a>{/if}
		<a href="/raw/{n.id}?baixar" download>Baixar</a>
		{#if n.mine}<button class="simples" onclick={() => (editing = true)}>Editar dados</button><button class="simples" onclick={trash}>Mover para a lixeira</button>{/if}
	</div>
	<div class={['meio', { zoomavel: n.media === 'image', perto: zoom.s > 1 }]} {@attach n.media === 'image' && zoom.attach()}>
		{#key n.id}
			{#if n.media === 'image' && broken !== n.id}<img src={(zoom.s > 1.2 && data.full) || `/tela/${n.id}?v=${n.mtime}`} style={zoom.style} draggable="false" alt={data.meta.title || n.name} {@attach watch(() => (broken = n.id))}>
			{:else if data.video === 'fila'}<div class="folha" role="status"><p><b>{n.name}</b></p><p>Preparando uma cópia que abre em qualquer navegador. Ela aparece aqui quando terminar.</p><a class="acao" href="/raw/{n.id}?baixar" download>Baixar o original</a></div>
			{:else if n.media === 'video' && data.video !== 'falhou' && broken !== n.id}<!-- svelte-ignore a11y_media_has_caption --><video {src} controls preload="metadata" poster={n.cover || undefined} {@attach watch(() => (broken = n.id))}></video>
			{:else if n.media === 'audio' && broken !== n.id}<audio {src} controls {@attach watch(() => (broken = n.id))}></audio>
			{:else}<div class="folha"><p><b>{n.name}</b></p><p>{n.info}</p>{#if data.video === 'falhou'}<p>Não consegui converter este vídeo. Baixe para ver no seu computador.</p>{:else if broken === n.id}<p>O navegador não abre este formato. Baixe para ver no seu computador.</p>{/if}<a class="acao" href="/raw/{n.id}?baixar" download>Baixar</a></div>{/if}
		{/key}
	</div>
	<Facts m={data.meta} media={n.media} base={data.base} />
</section>
{#if editing}<Edit id={n.id} onclose={() => (editing = false)} />{/if}
