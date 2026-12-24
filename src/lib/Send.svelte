<script lang="ts">
	import { page } from '$app/state';
	import { call } from './api.ts';
	import { isArchive, plain, size } from './text.ts';
	import { uploads } from './uploads.svelte.ts';
	import type { Folder } from './types.ts';
	let dialog: HTMLDialogElement, picker: HTMLInputElement, files = $state<File[]>(uploads.files), folders = $state<Folder[]>([]), dest = $state<number | 'new' | undefined>(), name = $state(''), secret = $state(false), extract = $state(true), error = $state(''), busy = $state(false);
	let stopped = $state<{ id: string; name: string; size: number; received: number }[]>([]);
	const total = $derived(files.reduce((s, f) => s + f.size, 0)), archives = $derived(files.filter((f) => isArchive(f.name)).length);
	const twin = $derived(dest === 'new' && folders.some((f) => !f.path.includes(' / ') && plain(f.path) === plain(name.trim())));
	const hint = $derived(!files.length ? 'Escolha os arquivos.' : !dest ? 'Escolha uma pasta para enviar.' : dest === 'new' && !name.trim() ? 'Dê um nome à pasta.' : twin ? 'Você já tem uma pasta com esse nome. Escolha-a na lista ou use outro.' : '');
	$effect(() => {
		dialog.showModal();
		call<Folder[]>('/api/folders').then((f) => { folders = f; const here = Number(page.params.id); dest ??= f.find((x) => x.id === here)?.id ?? (f.length ? undefined : 'new'); }).catch((e) => (error = e.message));
		if (!uploads.active) call<typeof stopped>('/api/uploads').then((s) => (stopped = s)).catch(() => {});
	});
	async function send(e: SubmitEvent) {
		e.preventDefault(); if (hint) return; busy = true; error = '';
		try {
			const id = dest === 'new' ? (await call<{ id: number }>('/api/nodes', 'POST', { name, isPrivate: secret })).id : dest!;
			const folder = dest === 'new' ? name.trim() : folders.find((f) => f.id === id)!.path;
			uploads.add(files.map((file) => ({ file, parentId: id, folder, extract: extract && isArchive(file.name) })));
			dialog.close();
		} catch (x) { error = (x as Error).message; busy = false; }
	}
	async function drop(id: string) { try { await call(`/api/uploads/${id}`, 'DELETE'); stopped = stopped.filter((s) => s.id !== id); } catch (x) { error = (x as Error).message; } }
</script>

<dialog bind:this={dialog} onclose={() => (uploads.open = false)} aria-labelledby="t-enviar">
	<form onsubmit={send} novalidate>
		<h2 id="t-enviar">{!files.length ? 'Enviar arquivos' : files.length === 1 ? `Enviar “${files[0].name}”` : `Enviar ${files.length} arquivos`}</h2>
		<div>
			<input class="oculto" type="file" multiple bind:this={picker} onchange={() => (files = [...(picker.files ?? [])])} tabindex="-1" aria-hidden="true">
			<button type="button" class={files.length ? 'simples' : 'acao'} onclick={() => picker.click()}>{files.length ? 'Trocar arquivos' : 'Escolher arquivos'}</button>
		</div>
		{#if stopped.length}<div class="parados"><p>Envios que pararam no meio. Escolha o mesmo arquivo e a mesma pasta para continuar.</p><ul>{#each stopped as s (s.id)}<li><span>{s.name}, {size(s.received)} de {size(s.size)}</span><button type="button" class="simples" onclick={() => drop(s.id)}>Descartar</button></li>{/each}</ul></div>{/if}
		<fieldset>
			<legend>Guardar em qual pasta?</legend>
			<div class="destinos">{#each folders as f (f.id)}<label class="opcao"><input type="radio" name="dest" value={f.id} bind:group={dest}> <span>{f.path}{#if f.hidden}{' '}<small>{f.guests.length ? `você e ${f.guests.join(', ')} veem` : 'só você vê'}</small>{/if}</span></label>{/each}</div>
			<label class="opcao"><input type="radio" name="dest" value="new" bind:group={dest}> Criar uma pasta</label>
			{#if dest === 'new'}<div class="nova">
				<!-- svelte-ignore a11y_autofocus -->
				<input type="text" bind:value={name} aria-label="Nome da pasta" placeholder="Nome da pasta" maxlength="80" autocomplete="off" autofocus>
				<label class="opcao"><input type="checkbox" bind:checked={secret}> Só eu posso ver</label>
			</div>{/if}
		</fieldset>
		{#if archives}<fieldset>
			<legend>{archives === 1 ? 'O que fazer com o pacote?' : `O que fazer com os ${archives} pacotes?`}</legend>
			<label class="opcao"><input type="radio" name="zip" value={true} bind:group={extract}> <span>Abrir como artbook<br><small>Vira uma pasta com capa e páginas em ordem</small></span></label>
			<label class="opcao"><input type="radio" name="zip" value={false} bind:group={extract}> Guardar como está</label>
		</fieldset>{/if}
		<div class="pe">
			<p class={{ falha: error }} role={error ? 'alert' : undefined}>{error || hint || 'Se a conexão cair, o envio continua de onde parou.'}</p>
			<button class="acao" disabled={!!hint || busy}>Enviar{total ? ` ${size(total)}` : ''}</button>
			<button type="button" class="simples" onclick={() => dialog.close()}>Cancelar</button>
		</div>
	</form>
</dialog>
