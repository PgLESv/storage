<script lang="ts">import { page } from '$app/state';</script>
<svelte:head><title>Storage</title></svelte:head>
<main class="erro-pagina"><h1>{page.status === 404 ? 'Isto não existe, ou não está mais aqui.' : page.error?.message ?? 'Algo falhou.'}</h1><p>{page.status === 404 ? 'O item pode ter sido movido, apagado ou tornado privado.' : 'Tente de novo em instantes.'}</p><a class="acao" href="/">Ir para as pastas</a></main>
