<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { call } from '#lib/api.ts';
	import { size } from '#lib/text.ts';
	import { notice } from '#lib/notice.svelte.ts';
	let { data } = $props();
	let name = $state(''), fresh = $state<{ name: string; password: string } | null>(null), busy = $state('');
	const act = async (what: string, fn: () => Promise<unknown>) => { busy = what; try { await fn(); await refreshAll(); } catch (e) { notice.show((e as Error).message); } finally { busy = ''; } };
	const create = (e: SubmitEvent) => { e.preventDefault(); act('create', async () => { fresh = { name: name.trim().toLowerCase(), ...(await call<{ password: string }>('/api/users', 'POST', { name })) }; name = ''; }); };
	const when = (t: number) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
</script>
<svelte:head><title>Contas e servidor</title></svelte:head>
<div class="miolo">
	<div class="titulo"><h1>Contas e servidor</h1></div>
	<section class="secao"><h2>Contas</h2>
		<ul class="lista">{#each data.users as u (u.id)}<li><span>{u.name}<small>{u.disabled_at ? 'Desativada' : u.is_admin ? 'Administrador' : 'Ativa'}</small></span>
			{#if u.id !== data.user.id}<button class="simples" onclick={() => act('reset', async () => { fresh = { name: u.name, ...(await call<{ password: string }>(`/api/users/${u.id}`, 'PATCH', { reset: true })) }; })}>Nova senha</button>
			<button class="simples" onclick={() => act('disable', () => call(`/api/users/${u.id}`, 'PATCH', { disabled: !u.disabled_at }))}>{u.disabled_at ? 'Reativar' : 'Desativar'}</button>{/if}</li>{/each}</ul>
		{#if fresh}<div class="senha" role="status"><p>Senha provisória de {fresh.name}: <code>{fresh.password}</code></p><p>Ela aparece só agora. Peça para trocar no primeiro acesso.</p></div>{/if}
		<form class="linha" onsubmit={create}><input bind:value={name} aria-label="Nome da nova conta" placeholder="Nome da nova conta" autocapitalize="none" autocomplete="off" required maxlength="32"><button class="acao" disabled={busy === 'create'}>Criar conta</button></form>
		<p>Desativar impede o acesso e mantém os arquivos.</p></section>
	<section class="secao"><h2>Arquivos</h2>
		<p>{data.ready ? `${size(data.free)} livres no disco.` : 'O disco dos arquivos não está disponível. Confira se ele está montado e se o arquivo .storage-root existe.'} {data.queue ? `${data.queue} itens na fila de miniaturas e metadados.` : ''}</p>
		{#if data.compact.days || data.compact.n}<p>{data.compact.n ? `${data.compact.n.toLocaleString('pt-BR')} ${data.compact.n === 1 ? 'foto compactada' : 'fotos compactadas'}, ${size(data.compact.saved)} a menos no disco.` : `Nenhuma foto compactada ainda. Isso acontece com os JPG que ninguém abre há ${data.compact.days} dias.`}</p>{/if}
		<p>{data.scan.at ? `Última varredura: ${when(data.scan.at)}. ${data.scan.added} novos, ${data.scan.missing} sumidos.` : 'Nenhuma varredura terminou ainda.'} O disco é conferido a cada 30 minutos.</p>
		<div class="linha"><button class="acao" disabled={busy === 'scan' || !data.ready} onclick={() => act('scan', () => call('/api/admin', 'POST', { action: 'scan' }))}>{busy === 'scan' ? 'Procurando…' : 'Procurar arquivos agora'}</button></div>
		{#if data.scan.notes.length}<ul class="lista">{#each data.scan.notes as n}<li><span>{n}</span></li>{/each}</ul>{/if}</section>
	{#if data.failures.length}<section class="secao"><h2>Falhas</h2>
		<ul class="lista">{#each data.failures as f (f.id)}<li><span>{f.name}, de {f.owner}<small>{f.kind === 'extract' ? 'Ao abrir o pacote' : 'Ao ler o arquivo'}: {f.error}</small></span></li>{/each}</ul>
		<div class="linha"><button class="acao" onclick={() => act('retry', () => call('/api/admin', 'POST', { action: 'retry' }))}>Tentar de novo</button></div></section>{/if}
</div>
