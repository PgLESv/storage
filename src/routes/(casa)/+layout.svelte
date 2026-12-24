<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { setPref } from '#lib/prefs.svelte.ts';
	import { uploads } from '#lib/uploads.svelte.ts';
	let { data, children } = $props();
	let q = $state(''), t: ReturnType<typeof setTimeout>, dragging = $state(0);
	const searching = $derived(page.url.pathname === '/busca'), others = $derived(page.url.searchParams.has('outros') || (page.data.node && !page.data.node.mine));
	const here = $derived(page.url.pathname === '/' || page.url.pathname.startsWith('/pasta/'));
	$effect(() => { const v = searching ? (page.url.searchParams.get('q') ?? '') : ''; if (document.activeElement?.id !== 'busca') q = v; });
	const search = () => { clearTimeout(t); t = setTimeout(() => goto(q.trim() ? `/busca?q=${encodeURIComponent(q)}` : '/', { replace: searching, reset: false }), 200); };
	const system = new MediaQuery('prefers-color-scheme: dark');
	let theme = $state(untrack(() => data.theme)), blur = $state(untrack(() => data.blur)), list = $state(untrack(() => data.list));
	const dark = $derived(theme ? theme === 'escuro' : system.current), root = () => document.documentElement;
	const keep = (name: string, v: string) => { document.cookie = `${name}=${v};path=/;samesite=lax;max-age=${v ? 31536000 : 0}`; };
	function switchTheme() { theme = dark ? 'claro' : 'escuro'; keep('tema', theme); root().dataset.tema = theme; setPref('paper', theme === 'escuro' ? 'noite' : 'papel'); }
	function switchBlur() { blur = !blur; keep('desfoque', blur ? '1' : ''); root().toggleAttribute('data-desfoque', blur); }
	function switchList() { list = !list; keep('lista', list ? '1' : ''); root().toggleAttribute('data-lista', list); }
	const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
</script>

<svelte:window
	ondragenter={(e) => { if (files(e)) dragging++; }} ondragleave={(e) => { if (files(e)) dragging = Math.max(0, dragging - 1); }}
	ondragover={(e) => { if (files(e)) e.preventDefault(); }}
	ondrop={(e) => { if (!files(e)) return; e.preventDefault(); dragging = 0; const f = [...e.dataTransfer!.files].filter((x) => x.size || x.type); if (f.length && !uploads.open) uploads.ask(f); }} />

<header class="topo">
	<a class="marca" href="/" style="text-decoration:none">Storage</a>
	<form class="busca" role="search" onsubmit={(e) => { e.preventDefault(); search(); }}><input type="search" id="busca" bind:value={q} oninput={search} placeholder="Buscar por título, autor ou tag" aria-label="Buscar por título, autor ou tag"></form>
	<button class="acao" onclick={() => uploads.ask()}>Enviar arquivos</button>
	<span class="conta"><a href="/conta">{data.user.name}</a></span>
</header>
<nav class="donos" aria-label="Acervo">
	<a href="/" aria-current={here && !others}>Minhas pastas</a>
	<a href="/?outros" aria-current={here && !!others}>De outras pessoas</a>
	<a href="/lixeira" aria-current={page.url.pathname === '/lixeira'}>Lixeira</a>
	<div class="aparencia"><button class="simples" onclick={switchList}>{list ? 'Ver em prateleiras' : 'Ver em lista'}</button><button class="simples" aria-pressed={blur} onclick={switchBlur}>{blur ? 'Mostrar prévias' : 'Desfocar prévias'}</button><button class="simples" onclick={switchTheme}>{dark ? 'Tema claro' : 'Tema escuro'}</button></div>
</nav>
<main id="conteudo">{@render children()}</main>
<div class="fim"></div>
{#if dragging}<div class="soltar">Solte para enviar</div>{/if}
