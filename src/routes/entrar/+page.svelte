<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	let { data, form } = $props();
	let elsewhere = $state(false);
	onMount(() => { elsewhere = location.origin !== data.origin; });
</script>
<svelte:head><title>Entrar no Storage</title></svelte:head>
<main id="entrar">
	<form method="POST" novalidate {@attach enhance()}>
		<h1>Storage</h1>
		<div class="cinta">
			<!-- svelte-ignore a11y_autofocus -->
			<label>Nome <input name="name" value={form?.name ?? ''} autocomplete="username" autocapitalize="none" spellcheck="false" autofocus></label>
			<label>Senha <input name="password" type="password" autocomplete="current-password"></label>
			<p id="erro" role="alert">{form?.message ?? (elsewhere ? `O login só funciona em ${data.origin}, o endereço definido em ORIGIN.` : '')}</p>
			<button>Entrar</button>
			<p>{data.empty ? 'Ainda não há contas. Crie a primeira no servidor: docker compose exec app node src/cli.ts nome' : 'Não tem conta ou esqueceu a senha? Peça ao administrador.'}</p>
		</div>
	</form>
</main>
