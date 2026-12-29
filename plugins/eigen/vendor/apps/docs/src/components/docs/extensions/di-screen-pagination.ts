// View-local widgets, not content: no Yjs updates, no new document nodes, no saved page numbers.
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { PageSetup } from '@workspace/lib/docs/eigendoc';
import { POSITIONED_SELECTOR, readOutline } from '@workspace/lib/docs/eigendoc';
import { planScreenGaps, type FlowBlock } from './di-page-plan';
import { pageScale } from './text-column';
import './di-screen-pagination.css';

const key = new PluginKey<DecorationSet>('diScreenPagination');
const CLASS = 'di-screen-page-gap';
const INNER = 'di-screen-toc-gap';
const GAP = 24;
type Options = { page: () => PageSetup; watchPage: (changed: () => void) => () => void };

export const DIScreenPagination = Extension.create<Options>({
    name: 'diScreenPagination',
    addOptions() {
        return { page: () => ({ width: 816, height: 1056, margin: { top: 96, bottom: 96, left: 96, right: 96 },
            headerDistance: 48, footerDistance: 48, differentFirstPage: false, pageless: false }), watchPage: () => () => {} };
    },
    addProseMirrorPlugins() {
        const { page, watchPage } = this.options;
        return [new Plugin<DecorationSet>({
            key,
            state: {
                init: () => DecorationSet.empty,
                apply(tr, previous) {
                    const next = tr.getMeta(key) as DecorationSet | undefined;
                    return next ?? (tr.docChanged ? previous.map(tr.mapping, tr.doc) : previous);
                },
            },
            props: { decorations: (state) => key.getState(state) ?? DecorationSet.empty },
            view(view) {
                let frame = 0, closed = false, signature = '';
                const root = view.dom;
                const schedule = () => {
                    if (closed || frame) return;
                    frame = requestAnimationFrame(() => { frame = 0; measure(); });
                };
                const measure = () => {
                    if (closed || view.composing || !root.isConnected) return;
                    const setup = page();
                    const publish = (next: DecorationSet, id: string) => {
                        if (id === signature) return;
                        signature = id;
                        view.dispatch(view.state.tr.setMeta(key, next).setMeta('addToHistory', false));
                    };
                    if (setup.pageless) {
                        root.querySelectorAll(`.${INNER}`).forEach(w => w.remove());
                        root.querySelectorAll<HTMLElement>('[data-di-screen-page]').forEach(w => { w.textContent = w.dataset.diSourcePage || ''; });
                        publish(DecorationSet.empty, 'pageless'); return;
                    }
                    const scale = pageScale(root);
                    if (!Number.isFinite(scale) || scale <= 0 || !root.offsetWidth) return;
                    // Hide only our own widgets for a synchronous measurement of the original flow. Their
                    // DOM is owned by ProseMirror's widget views, not by editable content. No reparenting.
                    const widgets = Array.from(root.querySelectorAll<HTMLElement>(`.${CLASS}`));
                    const oldDisplay = widgets.map((w) => w.style.display);
                    const blocks: FlowBlock[] = [];
                    const rows = new Map<number, HTMLElement[]>();
                    let valid = true;
                    try {
                        for (const w of widgets) w.style.display = 'none';
                        const origin = root.getBoundingClientRect().top;
                        view.state.doc.forEach((node, pos) => {
                            const element = view.nodeDOM(pos);
                            if (!(element instanceof HTMLElement)) { valid = false; return; }
                            const rect = element.getBoundingClientRect();
                            if (node.type.name === 'tableOfContents') {
                                const entries = Array.from(element.querySelectorAll<HTMLElement>(':scope > [data-di-toc-row]'));
                                if (entries.length) {
                                    rows.set(pos, entries);
                                    entries.forEach((entry, row) => {
                                        const r = entry.getBoundingClientRect();
                                        blocks.push({ pos, row, top: ((row === 0 ? rect.top : r.top) - origin) / scale,
                                            bottom: ((row === entries.length - 1 ? rect.bottom : r.bottom) - origin) / scale,
                                            explicit: false, keepWithNext: entry.hasAttribute('data-di-toc-note') });
                                    });
                                    return;
                                }
                            }
                            let bottom = rect.bottom;
                            // A cover's positioned figure can extend below the paragraph that owns it.
                            for (const box of element.querySelectorAll<HTMLElement>(POSITIONED_SELECTOR))
                                bottom = Math.max(bottom, box.getBoundingClientRect().bottom);
                            blocks.push({ pos, top: (rect.top - origin) / scale, bottom: (bottom - origin) / scale,
                                explicit: node.type.name === 'pageBreak', keepWithNext: node.type.name === 'heading' });
                        });
                    } finally {
                        widgets.forEach((w, i) => { w.style.display = oldDisplay[i] ?? ''; });
                    }
                    if (!valid) return;
                    const gaps = planScreenGaps(blocks, { height: setup.height, top: setup.margin.top, bottom: setup.margin.bottom, gap: GAP });
                    const id = JSON.stringify([setup.margin.left, setup.margin.right, setup.height, gaps]);
                    const makeGap = (gap: (typeof gaps)[number]) => {
                        const widget = document.createElement('div');
                        widget.className = CLASS;
                        widget.contentEditable = 'false';
                        widget.setAttribute('aria-hidden', 'true');
                        widget.style.height = `${gap.height}px`;
                        widget.style.marginLeft = `-${setup.margin.left}px`;
                        widget.style.marginRight = `-${setup.margin.right}px`;
                        const stripe = document.createElement('div');
                        stripe.className = 'di-screen-page-stripe';
                        stripe.style.top = `${gap.stripeTop}px`;
                        stripe.style.height = `${GAP}px`;
                        widget.append(stripe);
                        return widget;
                    };
                    // TOC is an atomic, non-editable node view. Fragment only its rendered lines, never its PM/Yjs node.
                    const wanted = new Map<HTMLElement, (typeof gaps)[number]>();
                    for (const gap of gaps) if (gap.row !== undefined) {
                        const entry = rows.get(gap.pos)?.[gap.row];
                        if (entry) wanted.set(entry, gap);
                    }
                    for (const widget of Array.from(root.querySelectorAll<HTMLElement>(`.${INNER}`))) {
                        const next = widget.nextElementSibling as HTMLElement | null;
                        const gap = next && wanted.get(next);
                        const stamp = gap && JSON.stringify([gap, setup.margin.left, setup.margin.right]);
                        if (!next || !gap || widget.dataset.diStamp !== stamp) widget.remove();
                        else wanted.delete(next);
                    }
                    for (const [entry, gap] of wanted) {
                        const widget = makeGap(gap);
                        widget.classList.add(INNER);
                        widget.dataset.diStamp = JSON.stringify([gap, setup.margin.left, setup.margin.right]);
                        entry.before(widget);
                    }
                    // Screen page labels only when the original cached label is absent. They count actual visual
                    // separators, not Word's sections or printed page numbers. No shared document mutation.
                    const outline = readOutline(view.state.doc);
                    const pageAt = (pos: number) => 1 + gaps.filter(gap => gap.pos <= pos).length;
                    root.querySelectorAll<HTMLElement>('[data-di-screen-page]').forEach(label => {
                        const heading = outline[Number(label.dataset.diScreenPage)];
                        const value = label.dataset.diSourcePage || (heading ? `~${pageAt(heading.pos)}` : '');
                        if (label.textContent !== value) label.textContent = value;
                    });
                    if (signature === id) return;
                    const decorations = gaps.filter(gap => gap.row === undefined).map(gap => Decoration.widget(gap.pos,
                        () => makeGap(gap), { side: -1, key: `di-gap-${gap.pos}-${gap.height}-${gap.stripeTop}-${setup.margin.left}-${setup.margin.right}`, ignoreSelection: true }));
                    publish(DecorationSet.create(view.state.doc, decorations), id);
                };
                const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
                observer?.observe(root);
                const unwatch = watchPage(schedule);
                root.addEventListener('load', schedule, true);
                root.addEventListener('compositionend', schedule);
                document.fonts?.addEventListener('loadingdone', schedule);
                window.addEventListener('resize', schedule);
                schedule();
                return {
                    update(updated, previous) {
                        if (updated.state.doc !== previous.doc) { signature = ''; schedule(); }
                    },
                    destroy() {
                        closed = true;
                        cancelAnimationFrame(frame);
                        observer?.disconnect();
                        root.querySelectorAll(`.${INNER}`).forEach(w => w.remove());
                        unwatch();
                        root.removeEventListener('load', schedule, true);
                        root.removeEventListener('compositionend', schedule);
                        document.fonts?.removeEventListener('loadingdone', schedule);
                        window.removeEventListener('resize', schedule);
                    },
                };
            },
        })];
    },
});
