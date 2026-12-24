import { refreshAll } from '$app/navigation';
/** Footer notice, with "Undo" when the action can be reversed. */
class Notice {
	text = $state(''); undo = $state<(() => Promise<unknown>) | undefined>(); #t?: ReturnType<typeof setTimeout>;
	show(text: string, undo?: () => Promise<unknown>) { this.text = text; this.undo = undo; clearTimeout(this.#t); this.#t = setTimeout(() => (this.text = ''), 8000); }
	async back() { const u = this.undo; this.text = ''; try { await u?.(); await refreshAll(); } catch (e) { this.show((e as Error).message); } }
}
export const notice = new Notice();
