export type Card = {
	id: number; kind: 'serie' | 'obra' | 'livro' | 'album' | 'pasta' | 'foto' | 'arquivo'; name: string; title: string; titleTr: string; author: string; info: string; owner: string; ownerId: number;
	isFolder: boolean; isPrivate: boolean; hidden: boolean; guests: string[]; media: string | null; cover: string; l: number; a: number; color: string; light: boolean; href: string; archive: boolean; num: number | null; percent: number;
};
export type Folder = { id: number; path: string; hidden: boolean; guests: string[] };
/** What a folder is. Empty = plain folder. */
export type FolderType = '' | 'gallery' | 'manga' | 'novel';
export type Meta = {
	title: string; titleTr: string; author: string; artist: string; handle: string; link: string; event: string; status: string; volumes: number | null; series: string; seriesIndex: number | null; language: string; publisher: string; published: string; description: string; rtl: boolean; names: string; tags: string[]
};
/** Artbook or series the item belongs to: whatever it lacks comes from here. */
export type Base = { id: number; title: string; media: string; meta: Meta };
export type Area = [number, number, number, number];
/** A block of text on the page. Each sentence carries the areas it covers, one per line or column. */
export type Block = { box: Area; parts: { ja: string; tr: string; areas: Area[] }[] };
