import { expect, test } from 'bun:test';
import { clearPositionedPageBreaks } from '../../../../components/docs/extensions/page-break-clearance';

function fixture(scale = 1) {
    const nodes: Array<{ kind: string; top: number; bottom: number; extra: number; style: { removeProperty: () => void; setProperty: (_: string, value: string) => void }; getBoundingClientRect: () => { top: number; bottom: number } }> = [];
    const add = (kind: string, top: number, bottom: number) => {
        const node = {
            kind, top, bottom, extra: 0,
            style: {
                removeProperty: () => { node.extra = 0; },
                setProperty: (_: string, value: string) => { node.extra = Number.parseFloat(value); },
            },
            getBoundingClientRect: () => {
                const shift = nodes.slice(0, nodes.indexOf(node)).reduce((sum, n) => sum + n.extra, 0);
                return { top: (node.top + shift) * scale, bottom: (node.bottom + shift + node.extra) * scale };
            },
        };
        nodes.push(node);
        return node;
    };
    const root = { querySelectorAll: (selector: string) => selector.includes(',') ? nodes : nodes.filter(n => n.kind === 'break') } as unknown as HTMLElement;
    const run = () => clearPositionedPageBreaks(root, '[data-layout="front"]', scale);
    return { add, run };
}

test('cover anchors clear the next chapter without changing document data', () => {
    const { add, run } = fixture();
    add('figure', 200, 400);
    add('figure', 790, 860);
    const br = add('break', 50, 70);
    const next = add('break', 120, 140);
    run();
    expect(br.extra).toBe(822);
    expect(next.extra).toBe(0);
    run();
    expect(br.extra).toBe(822); // Repeated layout must not grow indefinitely.
});

test('clearance is zoom-independent, segment-local, and removed when a figure shrinks', () => {
    const { add, run } = fixture(0.75);
    const cover = add('figure', 200, 400);
    const first = add('break', 50, 70);
    add('figure', 160, 180);
    const second = add('break', 120, 140);
    run();
    expect(first.extra).toBe(362);
    expect(second.extra).toBe(72);
    cover.bottom = 40;
    run();
    expect(first.extra).toBe(0);
    expect(second.extra).toBe(72);
});

test('a plain page break retains its existing gap', () => {
    const { add, run } = fixture();
    const first = add('break', 50, 70);
    run();
    expect(first.extra).toBe(0);
});
