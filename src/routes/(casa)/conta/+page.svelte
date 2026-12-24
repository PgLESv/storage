<script lang="ts">
	import { call } from '#lib/api.ts';
	let { data } = $props();
	let current = $state(''), next = $state(''), message = $state(''), bad = $state(false);
	async function change(e: SubmitEvent) { e.preventDefault(); try { await call('/api/password', 'POST', { current, next }); current = next = ''; bad = false; message = 'Senha trocada. As outras sessões desta conta foram encerradas.'; } catch (x) { bad = true; message = (x as Error).message; } }
</script>
<svelte:head><title>{data.user.name}</title></svelte:head>
<div class="miolo">
	<div class="titulo"><h1>{data.user.name}</h1></div>
	<div class="linha" style="gap:24px;align-items:center">{#if data.user.is_admin}<a href="/contas">Contas e servidor</a>{/if}<form method="POST" action="?/sair"><button class="simples">Sair</button></form></div>
	<section class="secao"><h2>Trocar senha</h2>
		<form onsubmit={change} class="campos" style="max-width:640px;margin-top:14px">
			<input type="hidden" autocomplete="username" value={data.user.name}>
			<label>Senha atual <input type="password" bind:value={current} autocomplete="current-password" required></label>
			<label>Senha nova, com 10 caracteres ou mais <input type="password" bind:value={next} autocomplete="new-password" minlength="10" required></label>
			<div class="larga"><button class="acao">Trocar senha</button></div>
		</form>
		<p class={{ falha: bad }} role="status">{message}</p></section>
</div>
