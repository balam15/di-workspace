// DI Workspace screen pagination. Never insert automatic breaks into the shared document.
export type FlowBlock = { pos: number; top: number; bottom: number; explicit: boolean; row?: number; keepWithNext?: boolean };
export type ScreenGap = { pos: number; height: number; stripeTop: number; row?: number };
export type PageGeometry = { height: number; top: number; bottom: number; gap: number };

export function planScreenGaps(blocks: readonly FlowBlock[], page: PageGeometry): ScreenGap[] {
    const capacity = page.height - page.top - page.bottom;
    if (![page.height, page.top, page.bottom, page.gap].every(Number.isFinite) || capacity < 1 ||
        page.top < 0 || page.bottom < 0 || page.gap < 1) return [];
    const gaps: ScreenGap[] = [];
    let start = 0, shift = 0, lastEnd = 0;
    let explicit = false, hasContent = false;
    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i]!;
        if (!Number.isFinite(block.top) || !Number.isFinite(block.bottom) || block.bottom < block.top) return [];
        const top = block.top + shift;
        // Keep a heading (or TOC note) with its first following line, if the group fits a page.
        let groupEnd = block.bottom;
        for (let j = i; blocks[j]?.keepWithNext && blocks[j + 1] && !blocks[j + 1]!.explicit; j++) {
            const candidate = blocks[j + 1]!.bottom;
            if (candidate - block.top > capacity) break;
            groupEnd = Math.max(groupEnd, candidate);
        }
        const fitEnd = groupEnd + shift;
        // A page-break marker belongs to the preceding page; consecutive explicit breaks retain a blank page.
        const overflow = hasContent && (lastEnd > start + capacity + 1 ||
            (!block.explicit && fitEnd > start + capacity + 1 && top > start + 1 && groupEnd - block.top <= capacity));
        if (explicit || (!block.explicit && overflow)) {
            const remainder = Math.max(0, start + capacity - top);
            const height = Math.ceil(remainder + page.bottom + page.gap + page.top);
            gaps.push({ pos: block.pos, height, stripeTop: height - page.top - page.gap, ...(block.row === undefined ? {} : { row: block.row }) });
            shift += height;
            start = top + height;
            lastEnd = start;
            hasContent = false;
        }
        lastEnd = Math.max(lastEnd, block.bottom + shift);
        hasContent ||= !block.explicit;
        explicit = block.explicit;
    }
    return gaps;
}
