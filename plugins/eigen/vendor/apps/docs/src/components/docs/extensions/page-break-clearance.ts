// Screen layout only: a positioned figure takes no space in the paragraph that anchors it.
// Reserve the necessary space before an explicit top-level page break so a cover cannot
// overlap the next chapter. Do not alter the shared ProseMirror/Yjs document or Word export.
export function clearPositionedPageBreaks(root: HTMLElement, positionedSelector: string, scale: number): void {
    const breaks = root.querySelectorAll<HTMLElement>(':scope > .page-break');
    if (breaks.length === 0) return;
    for (const mark of breaks) mark.style.removeProperty('--di-page-break-clearance');
    if (!Number.isFinite(scale) || scale <= 0) return;
    const marks = new Set<Element>(breaks);
    // The combined selector returns elements in document order. Measure each section only
    // after preceding breaks have been expanded; never carry an anchor across a page break.
    let bottom = -Infinity;
    for (const element of root.querySelectorAll<HTMLElement>(`:scope > .page-break, ${positionedSelector}`)) {
        if (!marks.has(element)) {
            const y = element.getBoundingClientRect().bottom;
            if (Number.isFinite(y)) bottom = Math.max(bottom, y);
            continue;
        }
        if (Number.isFinite(bottom)) {
            const top = element.getBoundingClientRect().top;
            const clearance = Math.ceil((bottom - top) / scale);
            if (Number.isFinite(clearance) && clearance > 0)
                element.style.setProperty('--di-page-break-clearance', `${clearance + 12}px`);
        }
        bottom = -Infinity;
    }
}
