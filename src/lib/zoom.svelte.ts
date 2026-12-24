const MAX = 8;
/** Zoom and pan for the first child of an element: wheel, pinch, drag and double click. 1 = the whole page fits. */
export class Zoom {
	s = $state(1); x = $state(0); y = $state(0);
	style = $derived(`transform:translate(${this.x}px,${this.y}px) scale(${this.s});--z:${this.s}`);
	#view?: HTMLElement;
	get #page() { return this.#view?.firstElementChild as HTMLElement | null | undefined; }
	/** Applies a position, without letting the page leave the screen. */
	#set(s: number, x: number, y: number) {
		const v = this.#view, p = this.#page; if (!v || !p) return;
		const axis = (t: number, at: number, size: number, room: number) => (size * s <= room ? (room - size * s) / 2 - at : Math.min(-at, Math.max(room - size * s - at, t)));
		this.s = s; this.x = s === 1 ? 0 : axis(x, p.offsetLeft, p.offsetWidth, v.clientWidth); this.y = s === 1 ? 0 : axis(y, p.offsetTop, p.offsetHeight, v.clientHeight);
	}
	/** Multiplies the zoom, keeping the given screen point still. Without a point, the center. */
	by(factor: number, cx?: number, cy?: number) {
		const v = this.#view, p = this.#page; if (!v || !p) return;
		const r = v.getBoundingClientRect(), px = (cx ?? r.left + r.width / 2) - r.left - p.offsetLeft, py = (cy ?? r.top + r.height / 2) - r.top - p.offsetTop;
		let s = Math.min(MAX, this.s * factor); if (s < 1.02) s = 1;
		this.#set(s, px - (px - this.x) * (s / this.s), py - (py - this.y) * (s / this.s));
	}
	reset() { this.s = 1; this.x = this.y = 0; }
	/** New page: same zoom, back to the corner where reading starts. */
	start(rtl: boolean) { this.#set(this.s, rtl ? -Infinity : Infinity, Infinity); }
	/** Brings something on the page into view. */
	show(el: Element) {
		if (this.s === 1 || !this.#view) return;
		const a = el.getBoundingClientRect(), v = this.#view.getBoundingClientRect(), d = (a0: number, a1: number, v0: number, v1: number) => (a0 < v0 ? v0 - a0 + 20 : a1 > v1 ? v1 - a1 - 20 : 0);
		this.#set(this.s, this.x + d(a.left, a.right, v.left, v.right), this.y + d(a.top, a.bottom, v.top, v.bottom));
	}
	/** busy: while true, one finger or the mouse button belongs to someone else. */
	attach = (busy = () => false) => (view: HTMLElement) => {
		this.#view = view;
		const on = new Map<number, { x: number; y: number }>(), stop = new AbortController(), o = { signal: stop.signal }; let from = { x: 0, y: 0 }, dragging = false;
		const spread = () => { const [a, b] = [...on.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
		view.addEventListener('pointerdown', (e) => { if (e.button || busy() || on.size > 1) return; on.set(e.pointerId, { x: e.clientX, y: e.clientY }); from = { x: e.clientX, y: e.clientY }; dragging = false; }, o);
		view.addEventListener('pointermove', (e) => {
			const last = on.get(e.pointerId); if (!last) return;
			const now = { x: e.clientX, y: e.clientY };
			if (on.size === 2) {
				const a = spread(); on.set(e.pointerId, now); const b = spread();
				this.by(b.d / a.d, a.x, a.y); this.#set(this.s, this.x + b.x - a.x, this.y + b.y - a.y);
			} else if (dragging || Math.hypot(now.x - from.x, now.y - from.y) > 4) {
				dragging = true; on.set(e.pointerId, now); if (this.s === 1) return;
				view.setPointerCapture(e.pointerId);   // only once it is really a drag: a simple click still reaches the sentence under it
				this.#set(this.s, this.x + now.x - last.x, this.y + now.y - last.y);
			}
		}, o);
		for (const t of ['pointerup', 'pointercancel'] as const) view.addEventListener(t, (e) => { on.delete(e.pointerId); }, o);
		view.addEventListener('pointerleave', (e) => { if (!view.hasPointerCapture(e.pointerId)) on.delete(e.pointerId); }, o);
		view.addEventListener('dblclick', (e) => { if (busy() || (e.target as Element).closest('button')) return; this.s > 1 ? this.reset() : this.by(2.5, e.clientX, e.clientY); }, o);
		// a trackpad pinch arrives as a wheel with Ctrl and very small steps
		view.addEventListener('wheel', (e) => { e.preventDefault(); this.by(Math.min(1.4, Math.max(0.7, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : e.ctrlKey ? 0.01 : 0.002)))), e.clientX, e.clientY); }, { ...o, passive: false });
		const size = new ResizeObserver(() => this.#set(this.s, this.x, this.y)); size.observe(view); if (view.firstElementChild) size.observe(view.firstElementChild);
		return () => { stop.abort(); size.disconnect(); };
	};
}
