<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { TocItem, View } from 'foliate-js/view.js';
	import mincho from '@fontsource/shippori-mincho/500.css?inline';
	import { call } from '#lib/api.ts';
	import Langs from '#lib/Langs.svelte';
	import { prefs, setPref } from '#lib/prefs.svelte.ts';
	import { japanese } from '#lib/text.ts';
	let { data } = $props();
	class Problem extends Error {}
	let host: HTMLElement, view: View | undefined, ready = $state(false), error = $state(''), toc = $state<{ label: string; href: string; depth: number }[]>([]), here = $state(''), percent = $state(0), ja = $state(false), title = $state('');
	let translated = $state(false), working = $state(false), bubble = $state<{ x: number; y: number; text: string; bad?: boolean } | null>(null), bubbleEl = $state<HTMLElement>(), index = $state<HTMLDetailsElement>(), look = $state<HTMLDetailsElement>();
	const back = $derived(data.trail.at(-2)), papers = { papel: ['#f3f4f4', '#000'], cinza: ['#cfd2d3', '#000'], noite: ['#23272a', '#d5d8d9'] } as const;
	const flat = (l?: TocItem[] | null, depth = 0): { label: string; href: string; depth: number }[] => (l ?? []).flatMap((t) => [{ label: t.label?.trim() || 'Sem título', href: t.href, depth }, ...flat(t.subitems, depth + 1)]);

	// Works are set in mincho. Inside the book (a blob: iframe) font addresses must be absolute
	const css = () => { const [bg, fg] = papers[prefs.paper]; return `${mincho.replaceAll(/url\((['"]?)\//g, `url($1${location.origin}/`)}
		html { font-size: ${prefs.size}px !important; background: ${bg}; color: ${fg}; } body { font-family: "Shippori Mincho", "Yu Mincho", serif !important; font-size: 1rem; line-height: 1.8; background: none !important; color: inherit !important; }
		p, li, blockquote, dd, div, span { color: inherit !important; font-family: inherit !important; line-height: inherit; } a:any-link { color: inherit; } img, svg { max-width: 100%; }
		::selection { background: #ffcb05; color: #000; }
		.storage-tr { display: block; font: 400 .87em/1.6 "M PLUS 1 Variable", sans-serif !important; writing-mode: horizontal-tb; text-indent: 0; margin: .9em 0 1.6em; padding-left: 18px; border-left: 5px solid #ffcb05; }`; };
	const style = () => { view?.renderer.setStyles?.(css()); view?.renderer.setAttribute('flow', prefs.flow); };

	let saving: ReturnType<typeof setTimeout>, cfi = '';
	onMount(() => {
		let gone = false;
		(async () => {
			try {
				const r = await fetch(`/raw/${data.node.id}?v=${data.node.mtime}`); if (!r.ok) throw new Problem('Não consegui baixar o livro. Tente de novo.');
				const file = new File([await r.blob()], data.node.name); await import('foliate-js/view.js'); if (gone) return;
				view = document.createElement('foliate-view') as View; host.append(view);
				try { await view.open(file); } catch (e) { console.error(e); throw new Problem('Este arquivo não abre no leitor. Ele pode estar com defeito ou protegido por DRM.'); }
				const m = view.book.metadata, lang = [m?.language ?? ''].flat()[0] || data.meta.language; ja = lang.startsWith('ja'); toc = flat(view.book.toc);
				view.addEventListener('load', (e) => { const { doc } = (e as CustomEvent<{ doc: Document }>).detail; listen(doc); if (translated) void chapter(doc); });
				view.addEventListener('relocate', (e) => { const d = (e as CustomEvent<{ cfi: string; fraction: number; tocItem?: { href: string; label: string } }>).detail; percent = d.fraction ?? 0; here = d.tocItem?.href ?? ''; title = d.tocItem?.label ?? ''; bubble = null; cfi = d.cfi; clearTimeout(saving); saving = setTimeout(save, 800); });
				view.addEventListener('external-link', (e) => { e.preventDefault(); const h = (e as CustomEvent<{ href: string }>).detail.href; if (/^https?:/i.test(h)) window.open(h, '_blank', 'noopener,noreferrer'); });
				view.renderer.setAttribute('max-inline-size', '720px'); view.renderer.setAttribute('margin', '40px'); style();
				await view.init({ lastLocation: data.progress?.locator, showTextStart: true });
				if (!ja && /[\u3040-\u30ff]/.test(view.renderer.getContents()[0]?.doc.body?.textContent?.slice(0, 5000) ?? '')) ja = true;   // many files do not declare their language
				ready = true;
			} catch (e) { console.error(e); if (!gone) error = e instanceof Problem ? e.message : 'O leitor não conseguiu abrir este livro.'; }
		})();
		return () => { gone = true; clearTimeout(saving); if (cfi) save(); view?.close(); view?.remove(); };
	});
	const save = () => { if (cfi && ready) call(`/api/nodes/${data.node.id}/progress`, 'PUT', { locator: cfi, percent }).catch(() => {}); };
	$effect(() => { void [prefs.size, prefs.paper, prefs.flow]; if (ready) style(); });

	/* Translation. Each one goes inside its own paragraph, at the end, so the saved position does not shift */
	const cache = new Map<string, string>();
	async function ask(text: string) { const k = prefs.lang + text; if (!cache.has(k)) cache.set(k, (await call<{ tr: string }>('/api/translate/text', 'POST', { id: data.node.id, text, to: prefs.lang })).tr); return cache.get(k)!; }
	let run = 0;
	const clean = (doc: Document) => doc.querySelectorAll('.storage-tr').forEach((x) => x.remove());
	const own = (el: Element) => { const c = el.cloneNode(true) as Element; c.querySelectorAll('.storage-tr, rt, rp').forEach((x) => x.remove()); return c.textContent!.replace(/\s+/g, ' ').trim(); };
	async function chapter(doc: Document) {
		const me = ++run; working = true; error = ''; clean(doc);
		const blocks = [...doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, dd, div')].filter((e) => !e.querySelector('p, div, h1, h2, h3, h4, h5, h6, li, blockquote, dd') && japanese(own(e)));
		try { for (const b of blocks) { const tr = await ask(own(b).slice(0, 4000)); if (me !== run) return; const s = doc.createElement('span'); s.className = 'storage-tr'; s.lang = prefs.lang; s.textContent = tr; b.append(s); } }
		catch (e) { if (me === run) { error = (e as Error).message; translated = false; } } finally { if (me === run) working = false; }
	}
	function toggle() { translated = !translated; run++; working = false; for (const { doc } of view!.renderer.getContents()) translated ? void chapter(doc) : clean(doc); }
	let lang = prefs.lang;
	$effect(() => { if (prefs.lang !== lang) { lang = prefs.lang; bubble = null; if (translated) for (const { doc } of view!.renderer.getContents()) void chapter(doc); } });

	function listen(doc: Document) {
		let t: ReturnType<typeof setTimeout>;
		doc.addEventListener('keydown', keys);
		doc.addEventListener('pointerdown', () => { index!.open = look!.open = false; });
		doc.addEventListener('selectionchange', () => {
			clearTimeout(t); bubble = null; if (!ja) return;
			t = setTimeout(async () => {
				const s = doc.getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return;
				const text = s.toString().trim(); if (!japanese(text)) return;
				const r = s.getRangeAt(0).getBoundingClientRect(), f = doc.defaultView!.frameElement!.getBoundingClientRect(), h = host.getBoundingClientRect(), above = r.top + f.top - h.top, below = r.bottom + f.top - h.top;
				const put = (text: string, bad = false) => { bubble = { x: r.left + f.left - h.left, y: below + 10, text, bad }; requestAnimationFrame(() => { if (!bubble || !bubbleEl) return; bubble.x = Math.max(12, Math.min(bubble.x, h.width - bubbleEl.offsetWidth - 12)); if (bubble.y + bubbleEl.offsetHeight > h.height) bubble.y = Math.max(8, above - bubbleEl.offsetHeight - 10); }); };
				put('Traduzindo…'); const still = () => doc.getSelection()?.toString().trim() === text;
				try { const tr = await ask(text.slice(0, 4000)); if (still()) put(tr); } catch (e) { if (still()) put((e as Error).message, true); }
			}, 350);
		});
	}
	function keys(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
		if (e.key === 'ArrowLeft') void view?.goLeft(); if (e.key === 'ArrowRight') void view?.goRight();
		if (e.key === 'Escape') { if (index!.open || look!.open) index!.open = look!.open = false; else if (bubble) bubble = null; else void goto(back ? `/pasta/${back.id}` : '/'); }
	}
	const corpo = (d: number) => setPref('size', Math.max(15, Math.min(31, prefs.size + d)));
</script>
<svelte:head><title>{data.meta.titleTr || data.node.title}</title></svelte:head>
<svelte:window onkeydown={keys} />

<section id="livro" data-fundo={prefs.paper} aria-label="Leitor de livros">
	<div class="barra">
		<a id="v-voltar" href={back ? `/pasta/${back.id}` : '/'}>Voltar{back ? ` a ${back.name}` : ''}</a>
		<a href="/pasta/{data.node.id}" aria-label="Dados do livro">Dados</a>
		<p>{data.node.title}{data.meta.titleTr ? `, ${data.meta.titleTr}` : ''}{title ? `, ${title}` : ''}</p>
		{#if ja}<div id="v-ja"><Langs /><button class="acao" onclick={toggle} disabled={!ready}>{working ? 'Traduzindo. Parar' : translated ? 'Esconder tradução' : 'Traduzir capítulo'}</button></div>{/if}
		<details bind:this={index} ontoggle={() => { if (index!.open) look!.open = false; }}><summary>Capítulos</summary><ol class="gaveta" style="max-height:70dvh;overflow-y:auto">{#each toc as t}<li><button class="simples" style="margin-left:{t.depth * 16}px" aria-current={t.href === here} onclick={() => { index!.open = false; void view!.goTo(t.href); }}>{t.label}</button></li>{:else}<li>Este livro não traz índice.</li>{/each}</ol></details>
		<details bind:this={look} ontoggle={() => { if (look!.open) index!.open = false; }}><summary>Aparência</summary><div class="gaveta">
			<div class="par" role="group" aria-label="Tamanho da letra">Letra <button class="simples" onclick={() => corpo(-2)}>Diminuir</button><button class="simples" onclick={() => corpo(2)}>Aumentar</button></div>
			<div class="par" role="group" aria-label="Cor do fundo">Fundo {#each [['papel', 'Claro'], ['cinza', 'Cinza'], ['noite', 'Noite']] as const as [k, l]}<button class="simples" aria-pressed={prefs.paper === k} onclick={() => setPref('paper', k)}>{l}</button>{/each}</div>
			<div class="par" role="group" aria-label="Como avançar">Texto <button class="simples" aria-pressed={prefs.flow === 'scrolled'} onclick={() => setPref('flow', 'scrolled')}>Rolagem</button><button class="simples" aria-pressed={prefs.flow === 'paginated'} onclick={() => setPref('flow', 'paginated')}>Páginas</button></div>
		</div></details>
	</div>
	<div id="rolo" bind:this={host}>
		{#if error}<p class="aviso falha" role="alert">{error}</p>{:else if !ready}<p class="aviso" role="status">Abrindo o livro…</p>{/if}
		{#if bubble}<div id="balao" role="status" bind:this={bubbleEl} lang={bubble.bad ? 'pt-BR' : prefs.lang} style="left:{bubble.x}px;top:{bubble.y}px">{bubble.text}</div>{/if}
	</div>
	<div class="lido"><button class="simples" onclick={() => view?.renderer.prev()} disabled={!ready}>Anterior</button><span>Leu {Math.round(percent * 100)}%</span><progress max="1" value={percent} aria-label="Quanto você leu"></progress><button class="simples" onclick={() => view?.renderer.next()} disabled={!ready}>Próxima</button></div>
</section>
