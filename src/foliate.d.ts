declare module 'foliate-js/view.js' {
	export type TocItem = { label: string; href: string; subitems?: TocItem[] | null };
	export class View extends HTMLElement {
		book: { metadata?: { title?: unknown; language?: string | string[] }; toc?: TocItem[] };
		renderer: HTMLElement & { setStyles?: (css: string) => void; getContents: () => { doc: Document; index: number }[]; next(): Promise<void>; prev(): Promise<void>; render?: () => void };
		open(f: File): Promise<void>; close(): void; init(o: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
		goTo(t: string | number): Promise<unknown>; goLeft(): Promise<void>; goRight(): Promise<void>;
	}
}
