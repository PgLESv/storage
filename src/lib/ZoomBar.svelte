<script lang="ts">
	import type { Zoom } from './zoom.svelte.ts';
	let { zoom }: { zoom: Zoom } = $props();
	function keys(e: KeyboardEvent) {
		if ((e.target as HTMLElement).matches('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === '+' || e.key === '=') zoom.by(1.25); if (e.key === '-') zoom.by(0.8); if (e.key === '0') zoom.reset();
	}
</script>
<svelte:window onkeydown={keys} />
<div class="lupa" role="group" aria-label="Zoom">
	<button aria-label="Diminuir" disabled={zoom.s <= 1} onclick={() => zoom.by(0.8)}>−</button>
	<button class="simples" title="Ajustar à tela" aria-label="Zoom em {Math.round(zoom.s * 100)}%. Ajustar à tela" onclick={() => zoom.reset()}>{Math.round(zoom.s * 100)}%</button>
	<button aria-label="Aumentar" disabled={zoom.s >= 8} onclick={() => zoom.by(1.25)}>+</button>
</div>
