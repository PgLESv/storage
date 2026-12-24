import { browser } from '$app/env';
type Prefs = { lang: 'pt' | 'en'; mode: 'uma' | 'duas' | 'rolagem'; size: number; paper: 'papel' | 'cinza' | 'noite'; flow: 'scrolled' | 'paginated' };
const start: Prefs = { lang: 'pt', mode: 'uma', size: 19, paper: 'papel', flow: 'scrolled' };
const read = (): Prefs => { try { return { ...start, paper: matchMedia('(prefers-color-scheme: dark)').matches ? 'noite' : 'papel', ...JSON.parse(localStorage.getItem('leitor') ?? '{}') }; } catch { return start; } };
/** Reader preferences, kept in this browser. */
export const prefs = $state<Prefs>(browser ? read() : start);
export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K]) { prefs[k] = v; try { localStorage.setItem('leitor', JSON.stringify(prefs)); } catch { /* private browsing */ } }
