<script lang="ts">
	import '@fontsource-variable/m-plus-1';
	import '@fontsource/shippori-mincho/500.css';
	import '../app.css';
	import { notice } from '#lib/notice.svelte.ts';
	import { uploads } from '#lib/uploads.svelte.ts';
	import Send from '#lib/Send.svelte';
	let { children } = $props();
</script>

<svelte:window onbeforeunload={(e) => { if (uploads.active) e.preventDefault(); }} />
{@render children()}
{#if uploads.open}<Send />{/if}
{#if notice.text}<div class="aba" id="recado" role="status"><span>{notice.text}</span>{#if notice.undo}<button class="simples" onclick={() => notice.back()}>Desfazer</button>{/if}</div>{/if}
{#if uploads.text || uploads.failed.length}<div class="envio" id="envio" role="status">
	<span>{uploads.text}{#if uploads.failed.length}{' '}<b>Não enviado: {uploads.failed.join(' ')}</b>{/if}</span>
	{#if uploads.active}<progress max="100" value={uploads.percent} aria-label="Progresso do envio"></progress>{:else if uploads.failed.length}<button class="simples" onclick={() => (uploads.failed = [])}>Fechar</button>{/if}
</div>{/if}
