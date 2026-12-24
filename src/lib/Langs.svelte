<script lang="ts">import { prefs, setPref } from './prefs.svelte.ts';</script>
<div class="idiomas" role="group" aria-label="Traduzir para">
	<button aria-pressed={prefs.lang === 'pt'} onclick={() => setPref('lang', 'pt')}>Português</button><button aria-pressed={prefs.lang === 'en'} onclick={() => setPref('lang', 'en')}>Inglês</button>
</div>
